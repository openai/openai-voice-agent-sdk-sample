import asyncio
import binascii
import os
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from logging import getLogger
from pathlib import Path
from sys import getsizeof
from typing import TypeVar

import numpy as np
from agents import (
    AgentsException,
    RawResponsesStreamEvent,
    RunConfig,
    RunItemStreamEvent,
    Runner,
    TResponseInputItem,
)
from agents.voice import (
    AudioInput,
    TTSModelSettings,
    VoicePipeline,
    VoicePipelineConfig,
    VoiceStreamEventAudio,
    VoiceWorkflowBase,
)
from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from openai import OpenAIError
from openai.types.responses import ResponseTextDeltaEvent
from websockets.exceptions import WebSocketException

from app.agent_config import starting_agent
from app.utils import (
    InvalidMessage,
    append_audio,
    audio_event,
    parse_message,
    user_input,
)

load_dotenv(Path(__file__).resolve().parents[1] / ".env", override=True)

app = FastAPI()
logger = getLogger(__name__)

MAX_QUEUED_FRAMES = 32
MAX_QUEUED_BYTES = 16 * 1024 * 1024  # Allows one 3-minute base64 recording and history.

Event = TypeVar("Event")


@asynccontextmanager
async def managed_stream(
    stream: AsyncIterator[Event],
) -> AsyncGenerator[AsyncIterator[Event], None]:
    # The SDK promises only AsyncIterator. Close its generators promptly on disconnect.
    try:
        yield stream
    finally:
        if isinstance(stream, AsyncGenerator):
            await stream.aclose()


class Workflow(VoiceWorkflowBase):
    """One conversation per socket, shared by text and voice turns."""

    def __init__(self, websocket: WebSocket):
        self.websocket = websocket
        self.reset()

    def reset(self) -> None:
        # None means this recording was rejected. Ignore its tail until commit or reset.
        self.audio: bytearray | None = bytearray()
        self.history: list[TResponseInputItem] = []
        self.agent = starting_agent

    async def update(self, inputs: list[TResponseInputItem], reason: str) -> None:
        await self.websocket.send_json(
            {
                "type": "history.updated",
                "reason": reason,
                "inputs": inputs,
                "agent_name": self.agent.name,
            }
        )

    async def run(self, transcription: str) -> AsyncIterator[str]:
        # Only commit a turn once the runner has completed. Keep streamed display
        # items separate from the runner's input so tools never appear twice.
        items: list[TResponseInputItem] = [
            *self.history,
            {"type": "message", "role": "user", "content": transcription},
        ]
        await self.update(items, "user.input")
        output = Runner.run_streamed(
            self.agent,
            items.copy(),
            run_config=RunConfig(trace_include_sensitive_data=False),
        )
        partial = ""
        async with managed_stream(output.stream_events()) as events:
            try:
                async for event in events:
                    if isinstance(event, RunItemStreamEvent):
                        items.append(event.item.to_input_item())
                        partial = ""
                        await self.update(items, "response.input_item")
                    elif isinstance(event, RawResponsesStreamEvent) and isinstance(
                        event.data, ResponseTextDeltaEvent
                    ):
                        partial += event.data.delta
                        await self.update(
                            [
                                *items,
                                {
                                    "type": "message",
                                    "role": "assistant",
                                    "content": partial,
                                },
                            ],
                            "response.text.delta",
                        )
                        yield event.data.delta
            except (WebSocketDisconnect, asyncio.CancelledError, GeneratorExit):
                output.cancel()
                raise

        self.history = output.to_input_list()
        self.agent = output.last_agent
        await self.update(self.history, "response.done")

    async def run_audio(self, buffer: bytearray) -> None:
        pipeline = VoicePipeline(
            workflow=self,
            config=VoicePipelineConfig(
                # The SDK counts chunks. Forward each Realtime audio delta.
                tts_settings=TTSModelSettings(voice="marin", buffer_size=1),
                trace_include_sensitive_data=False,
                trace_include_sensitive_audio_data=False,
            ),
        )
        output = await pipeline.run(AudioInput(np.frombuffer(buffer, dtype="<i2")))
        async with managed_stream(output.stream()) as events:
            async for event in events:
                if isinstance(event, VoiceStreamEventAudio) and event.data is not None:
                    await self.websocket.send_json(audio_event(event.data))
        await self.websocket.send_json({"type": "audio.done"})

    async def handle(self, frame: str | None) -> None:
        message: dict = {}
        try:
            message = parse_message(frame)
            match message:
                case {"type": "history.update", "inputs": [], "reset_agent": True}:
                    self.reset()
                case {"type": "history.update", "inputs": list() as inputs}:
                    if text := user_input(inputs):
                        if self.audio is not None:
                            self.audio.clear()
                        async for _ in self.run(text):
                            pass  # Only voice needs to forward the deltas to TTS.
                case {"type": "input_audio_buffer.append"}:
                    if self.audio is None:
                        return
                    delta = message.get("delta")
                    if not isinstance(delta, str):
                        raise InvalidMessage("Expected base64 audio.")
                    append_audio(self.audio, delta)
                case {"type": "input_audio_buffer.commit"}:
                    buffer, self.audio = self.audio, bytearray()
                    if buffer is None:
                        return  # The rejected append already reported the failure.
                    if not buffer:
                        raise InvalidMessage("No audio to process.")
                    try:
                        await self.run_audio(buffer)
                    except (
                        RuntimeError,
                        OSError,
                        WebSocketException,
                        binascii.Error,
                    ) as error:
                        # Realtime can report a failed response or a dropped connection.
                        raise OpenAIError("Realtime speech failed.") from error
                case _:
                    raise InvalidMessage("Invalid message.")
        except InvalidMessage as error:
            if self.audio or message.get("type") == "input_audio_buffer.append":
                self.audio = None
            await self.send_error(str(error))
        except (AgentsException, OpenAIError, TimeoutError) as error:
            logger.error("Agent turn failed (%s)", type(error).__name__)
            await self.send_error("Agent turn failed.")

    async def send_error(self, message: str) -> None:
        await self.websocket.send_json(
            {"type": "error", "message": message, "inputs": self.history}
        )


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    # HTTP CORS middleware does not check WebSocket handshakes.
    origin = os.getenv("FRONTEND_ORIGIN")
    allowed = {origin} if origin else {"http://localhost:3000", "http://127.0.0.1:3000"}
    if websocket.headers.get("origin") not in allowed:
        await websocket.close(code=1008)
        return

    await websocket.accept()
    workflow = Workflow(websocket)
    frames: asyncio.Queue[str | None] = asyncio.Queue(maxsize=MAX_QUEUED_FRAMES)
    queued_bytes = 0

    async def process_frames() -> None:
        nonlocal queued_bytes
        while True:
            text = await frames.get()
            queued_bytes -= getsizeof(text)
            await workflow.handle(text)
            frames.task_done()
            del text  # Release a completed recording while the connection is idle.

    # One worker owns the conversation. Never wait on the worker or a full
    # queue while reading, or a disconnect can be hidden behind a queued turn.
    try:
        async with asyncio.TaskGroup() as tasks:
            worker = tasks.create_task(process_frames())
            try:
                while True:
                    frame = await websocket.receive()
                    if frame["type"] == "websocket.disconnect":
                        return
                    text = frame.get("text")
                    queued_bytes += getsizeof(text)
                    if frames.full() or queued_bytes > MAX_QUEUED_BYTES:
                        break
                    frames.put_nowait(text)
                    del frame, text
            finally:
                worker.cancel()
        await websocket.close(code=1013, reason="Too many pending messages.")
    except* WebSocketDisconnect:
        pass  # A write raced the close frame.


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host="127.0.0.1", port=8000, reload=True)

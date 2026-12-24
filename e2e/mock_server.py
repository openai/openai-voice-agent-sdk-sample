"""Serve the real app locally, replacing model calls with deterministic streams."""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator, Mapping
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Self
from unittest.mock import patch

import numpy as np
from agents import Agent, RawResponsesStreamEvent
from agents.voice import (
    AudioInput,
    TTSModel,
    VoicePipelineConfig,
    VoiceStreamEventAudio,
    VoiceWorkflowBase,
)
from fastapi import FastAPI
from openai.types.responses import ResponseTextDeltaEvent

with patch("dotenv.load_dotenv", return_value=False):
    import server

app = server.app
resume = asyncio.Event()


@app.post("/resume")
async def resume_stream() -> None:
    resume.set()


def run_streamed(
    agent: Agent, history: list[dict[str, str]], **kwargs: object
) -> SimpleNamespace:
    text = history[-1]["content"]
    turn = sum(item.get("role") == "user" for item in history)
    reply = {"type": "message", "role": "assistant", "content": f"Reply {turn}: {text}"}

    async def events() -> AsyncIterator[RawResponsesStreamEvent]:
        if text == "pause":
            resume.clear()
            yield RawResponsesStreamEvent(
                data=ResponseTextDeltaEvent.model_construct(
                    type="response.output_text.delta", delta="Thinking"
                )
            )
            await asyncio.wait_for(resume.wait(), timeout=15)

    return SimpleNamespace(
        cancel=lambda: None,
        last_agent=agent,
        stream_events=events,
        to_input_list=lambda: [*history, reply],
    )


class VoicePipeline:
    def __init__(
        self,
        *,
        workflow: VoiceWorkflowBase,
        stt_model: str,
        tts_model: TTSModel,
        config: VoicePipelineConfig,
    ) -> None:
        self.workflow = workflow

    async def run(self, audio: AudioInput) -> Self:
        assert audio.frame_rate == 24000 and np.any(audio.buffer)
        return self

    async def stream(self) -> AsyncIterator[VoiceStreamEventAudio]:
        async for _ in self.workflow.run("spoken input"):
            pass
        # Keep playback active long enough to exercise the stop control.
        for _ in range(10):
            yield VoiceStreamEventAudio(data=np.ones(24000, dtype=np.int16))


server_lifespan = app.router.lifespan_context


@asynccontextmanager
async def mock_models(
    application: FastAPI,
) -> AsyncGenerator[Mapping[str, object], None]:
    with (
        patch.object(server.Runner, "run_streamed", run_streamed),
        patch.object(server, "VoicePipeline", VoicePipeline),
    ):
        async with server_lifespan(application) as state:
            yield state or {}


app.router.lifespan_context = mock_models

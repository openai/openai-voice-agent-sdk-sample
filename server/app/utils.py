import base64
import json

import numpy as np

MAX_AUDIO_BYTES = 180 * 24_000 * 2  # Three minutes of mono PCM16 at 24 kHz.
MAX_TEXT_LENGTH = 16_000


class InvalidMessage(ValueError):
    """A validation failure with a safe, client-facing message."""


def parse_message(text: str | None) -> dict:
    if text is None:
        raise InvalidMessage("Send JSON in a text frame.")
    try:
        message = json.loads(text)
    except (ValueError, RecursionError) as error:
        raise InvalidMessage("Invalid JSON.") from error
    if not isinstance(message, dict):
        raise InvalidMessage("Expected a JSON object.")
    return message


def user_input(inputs: list) -> str | None:
    # The UI also syncs its current history before sending audio. Never accept
    # earlier messages, agent instructions, or tool results from the client.
    if not inputs:
        return None
    item = inputs[-1]
    if not isinstance(item, dict):
        raise InvalidMessage("Expected a message.")
    if item.get("role") != "user":
        if item.get("role") == "assistant" or item.get("type"):
            return None
        raise InvalidMessage("Expected a message.")
    content = item.get("content")
    if not isinstance(content, str) or not content.strip():
        raise InvalidMessage("Expected non-empty user text.")
    if len(content) > MAX_TEXT_LENGTH:
        raise InvalidMessage("Message too long.")
    try:
        content.encode("utf-8")
    except UnicodeEncodeError as error:
        raise InvalidMessage("Invalid user text.") from error
    return content


def append_audio(buffer: bytearray, delta: str) -> None:
    remaining = MAX_AUDIO_BYTES - len(buffer)
    if len(delta) > 4 * ((remaining + 2) // 3):
        raise InvalidMessage("Recording too long.")
    try:
        chunk = base64.b64decode(delta, validate=True)
    except ValueError as error:
        raise InvalidMessage("Invalid base64 audio.") from error
    if not chunk or len(chunk) % 2:
        raise InvalidMessage("Expected complete PCM16 samples.")
    if len(chunk) > remaining:
        raise InvalidMessage("Recording too long.")
    buffer.extend(chunk)


def audio_event(data: np.ndarray) -> dict:
    return {
        "type": "response.audio.delta",
        "delta": base64.b64encode(data.tobytes()).decode("ascii"),
        "output_index": 0,
        "content_index": 0,
        "item_id": "",
        "response_id": "",
        "event_id": "",
    }

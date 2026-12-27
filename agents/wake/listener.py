"""Listen for the wake word, record one command, send it to the hub (NX-805).

Everything before the wake word stays on this laptop: 80 ms pieces of sound go through a tiny
model on the CPU and are thrown away. Only the command after it is sent, to our own hub.

This file has no microphone in it: it gets pieces of sound from outside. So the tests can feed
it recordings, and __main__.py feeds it the real microphone.
"""

import io
import logging
import wave
from collections import deque
from collections.abc import Iterable
from enum import Enum
from typing import Protocol

import httpx
from pydantic import BaseModel

from hub.devices.protocol import DEVICE_HEADER
from hub.schemas import AssistantReply

logger = logging.getLogger("nexus.wake")

RATE = 16_000  # samples a second, 16 bit, one channel: what the wake word model expects
FRAME = 1_280  # samples in one piece: 80 ms
FRAME_BYTES = FRAME * 2
FRAMES_PER_SECOND = RATE / FRAME
SILENCE_FRAMES = round(1.0 * FRAMES_PER_SECOND)  # this long quiet: the command is over
WAIT_FRAMES = round(4.0 * FRAMES_PER_SECOND)  # nobody says anything: give up
MAX_FRAMES = round(12.0 * FRAMES_PER_SECOND)


class Detector(Protocol):
    """The two small models: is this the wake word, and is this speech?"""

    def is_wake_word(self, frame: bytes) -> bool: ...

    def is_speech(self, frame: bytes) -> bool: ...

    def reset(self) -> None: ...


class Event(Enum):
    WOKE = "woke"  # beep now: Nexus is listening
    GAVE_UP = "gave up"  # nobody spoke after the wake word


class Command(BaseModel):
    wav: bytes


class Listener:
    """Turns pieces of sound into events: woke, a finished command, or gave up."""

    def __init__(self, detector: Detector) -> None:
        self._detector = detector
        self._recording: list[bytes] | None = None  # None: waiting for the wake word
        self._quiet = 0
        self._spoke = False

    def feed(self, frame: bytes) -> Event | Command | None:
        if self._recording is None:
            if not self._detector.is_wake_word(frame):
                return None
            self._recording, self._quiet, self._spoke = [], 0, False
            return Event.WOKE

        self._recording.append(frame)
        if self._detector.is_speech(frame):
            self._spoke, self._quiet = True, 0
        else:
            self._quiet += 1
        if not self._spoke:
            return self._finish(Event.GAVE_UP) if self._quiet >= WAIT_FRAMES else None
        if self._quiet >= SILENCE_FRAMES or len(self._recording) >= MAX_FRAMES:
            return self._finish(Command(wav=to_wav(self._recording)))
        return None

    def _finish(self, event: Event | Command) -> Event | Command:
        self._recording = None
        self._detector.reset()  # or the same wake word could trigger it again
        return event


def to_wav(frames: Iterable[bytes]) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(RATE)
        wav_file.writeframes(b"".join(frames))
    return buffer.getvalue()


class OpenWakeWordDetector:
    """openWakeWord for the word, and the Silero model that comes with it for speech."""

    def __init__(self, word: str, threshold: float) -> None:
        from openwakeword.model import Model
        from openwakeword.vad import VAD

        self._word = Model(wakeword_models=[word], inference_framework="onnx")
        self._speech = VAD()
        self._threshold = threshold
        self._recent: deque[float] = deque(maxlen=3)

    def is_wake_word(self, frame: bytes) -> bool:
        import numpy as np

        scores = self._word.predict(np.frombuffer(frame, dtype=np.int16))
        return max(scores.values(), default=0.0) >= self._threshold

    def is_speech(self, frame: bytes) -> bool:
        import numpy as np

        self._recent.append(float(self._speech.predict(np.frombuffer(frame, dtype=np.int16))))
        return max(self._recent) >= 0.5

    def reset(self) -> None:
        self._word.reset()
        self._speech.reset_states()
        self._recent.clear()


class HubVoice:
    """Sends a command to the hub and brings back the spoken answer."""

    def __init__(self, client: httpx.Client, device_id: str, token: str) -> None:
        self._client = client
        self._headers = {"Authorization": f"Bearer {token}", DEVICE_HEADER: device_id}

    def ask(self, wav: bytes) -> bytes | None:
        """The answer as a WAV file, or None if there is nothing to play."""
        response = self._client.post(
            "/assistant/voice",
            content=wav,
            headers={**self._headers, "Content-Type": "audio/wav"},
        )
        if response.is_error:
            logger.warning("The hub said %d: %s", response.status_code, response.text[:200])
            return None
        reply = AssistantReply.model_validate_json(response.content)
        logger.info("Heard %r, answered %r", reply.transcript, reply.reply)
        if reply.pending_action:
            # Anyone in the room can speak. Closing an app needs the PIN, so only the phone.
            action_id = reply.pending_action.action_id
            self._client.post(f"/actions/{action_id}/cancel", headers=self._headers)
            logger.info("Not done: closing an app needs the PIN, ask from the phone")
            return None
        if not reply.audio_url:
            return None
        sound = self._client.get(reply.audio_url, headers=self._headers)
        return None if sound.is_error else sound.content

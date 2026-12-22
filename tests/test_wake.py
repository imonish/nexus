"""Tests for the wake word listener (NX-805), without a microphone or models."""

import io
import json
import wave

import httpx
import pytest
from pydantic import ValidationError

from agents.wake.config import WakeSettings
from agents.wake.listener import (
    FRAME_BYTES,
    MAX_FRAMES,
    SILENCE_FRAMES,
    WAIT_FRAMES,
    Command,
    Event,
    HubVoice,
    Listener,
)

WAKE, TALK, QUIET = (bytes([n]) * FRAME_BYTES for n in (1, 2, 0))


class FakeDetector:
    resets = 0

    def is_wake_word(self, frame: bytes) -> bool:
        return frame == WAKE

    def is_speech(self, frame: bytes) -> bool:
        return frame == TALK

    def reset(self) -> None:
        self.resets += 1


def feed(listener: Listener, *frames: bytes) -> list[Event | Command]:
    return [event for frame in frames if (event := listener.feed(frame)) is not None]


def test_only_what_comes_after_the_wake_word_is_recorded() -> None:
    listener = Listener(detector := FakeDetector())
    assert feed(listener, *[TALK] * 50) == []  # ordinary talk in the room: nothing is kept
    events = feed(listener, WAKE, QUIET, TALK, TALK, *[QUIET] * SILENCE_FRAMES)
    assert events[0] is Event.WOKE
    assert isinstance(events[1], Command)
    with wave.open(io.BytesIO(events[1].wav)) as wav_file:
        assert (wav_file.getframerate(), wav_file.getnchannels()) == (16_000, 1)
        assert wav_file.getnframes() * 2 == FRAME_BYTES * (3 + SILENCE_FRAMES)
    assert detector.resets == 1
    assert feed(listener, TALK) == []  # waiting for the wake word again


def test_gives_up_when_nobody_speaks_and_stops_a_long_command() -> None:
    listener = Listener(FakeDetector())
    assert feed(listener, WAKE, *[QUIET] * WAIT_FRAMES) == [Event.WOKE, Event.GAVE_UP]
    events = feed(listener, WAKE, *[TALK] * MAX_FRAMES)
    assert isinstance(events[-1], Command)


def hub_voice(reply: dict, calls: list[tuple[str, str, str]]) -> HubVoice:
    def handle(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.path, request.headers["x-nexus-device"]))
        if request.url.path == "/assistant/voice":
            return httpx.Response(200, content=json.dumps(reply))
        return httpx.Response(200, content=b"sound")

    client = httpx.Client(base_url="http://hub", transport=httpx.MockTransport(handle))
    return HubVoice(client, "wake", "token")


def test_plays_the_answer() -> None:
    calls: list[tuple[str, str, str]] = []
    voice = hub_voice({"reply": "Hi", "audio_url": "/assistant/audio/a"}, calls)
    assert voice.ask(b"wav") == b"sound"
    assert calls[-1] == ("GET", "/assistant/audio/a", "wake")


def test_nobody_in_the_room_can_close_an_app_by_voice() -> None:
    calls: list[tuple[str, str, str]] = []
    pending = {
        "action_id": "a1",
        "device_id": "legion",
        "action": "kill_process",
        "summary": "Close chrome.exe (PID 1) on legion",
        "state": "needs_confirmation",
    }
    voice = hub_voice({"reply": "?", "pending_action": pending, "audio_url": "/x"}, calls)
    assert voice.ask(b"wav") is None
    assert calls[-1] == ("POST", "/actions/a1/cancel", "wake")


def test_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("WAKE_HUB_URL", "http://legion:8000/")
    assert WakeSettings(_env_file=None).hub_url == "http://legion:8000"
    monkeypatch.setenv("WAKE_HUB_URL", "legion:8000")
    with pytest.raises(ValidationError):
        WakeSettings(_env_file=None)

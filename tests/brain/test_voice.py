"""Tests for voice (NX-801 to NX-803) with a pretend speech engine: fast, no models needed."""

import sys
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from hub.brain.api import MAX_VOICE_BYTES
from hub.brain.ollama import ModelAnswer
from hub.config import Settings
from hub.speech import SpeechEngine, SpeechError, SpokenReplies, UnreadableAudio, spoken
from hub.speech.replies import KEEP_COUNT, KEEP_SECONDS, MAX_SPOKEN
from tests.brain.test_assistant import script
from tests.helpers import OWNER, pair


class FakeSpeech:
    def __init__(self) -> None:
        self.heard: str | Exception = "How is my Legion?"
        self.recordings: list[bytes] = []
        self.said: list[str] = []
        self.silent = False

    def transcribe(self, audio: bytes) -> str:
        self.recordings.append(audio)
        if isinstance(self.heard, Exception):
            raise self.heard
        return self.heard

    def speak(self, text: str) -> bytes:
        if self.silent:
            raise SpeechError("The hub's voice file is missing")
        self.said.append(text)
        return b"RIFF-sound"


@pytest.fixture
def speech(client: TestClient) -> FakeSpeech:
    fake = FakeSpeech()
    client.app.state.speech = fake
    script(client, ModelAnswer(text="Close chrome.exe (PID 42)? It is fine."))
    return fake


def talk(
    client: TestClient, headers: dict[str, str] = OWNER, data: bytes = b"m4a"
) -> httpx.Response:
    sound = {**headers, "Content-Type": "audio/m4a"}
    return client.post("/assistant/voice", content=data, headers=sound)


def test_a_spoken_question_gets_a_spoken_answer(client: TestClient, speech: FakeSpeech) -> None:
    phone, other = pair(client, "phone", kind="phone"), pair(client, "browser", kind="app")
    body = talk(client, phone).json()

    assert speech.recordings == [b"m4a"]
    assert body["transcript"] == "How is my Legion?"
    assert body["reply"] == "Close chrome.exe (PID 42)? It is fine."
    assert speech.said == ["Close chrome? It is fine."]
    assert list(body["timings_ms"]) == ["hear", "brain", "speak"]

    sound = client.get(body["audio_url"], headers=phone)
    assert (sound.content, sound.headers["content-type"]) == (b"RIFF-sound", "audio/wav")
    assert client.get(body["audio_url"], headers=other).status_code == 404  # not their answer
    assert client.get(body["audio_url"]).status_code == 401


def test_a_stranger_is_refused_before_the_upload_is_read(
    client: TestClient, speech: FakeSpeech
) -> None:
    assert talk(client, {}).status_code == 401
    assert talk(client, pair(client, "legion")).status_code == 403
    assert speech.recordings == []


@pytest.mark.parametrize(
    ("heard", "status", "message"),
    [
        ("", 422, "didn't hear"),
        (UnreadableAudio("The hub could not read that recording"), 400, "could not read"),
        (SpeechError("Voice is not installed"), 503, "not installed"),
    ],
)
def test_voice_problems_are_readable(
    client: TestClient, speech: FakeSpeech, heard: str | Exception, status: int, message: str
) -> None:
    speech.heard = heard
    response = talk(client)
    assert response.status_code == status
    assert message in response.json()["detail"]


def test_bad_uploads(client: TestClient, speech: FakeSpeech) -> None:
    assert talk(client, data=b"").status_code == 400
    assert talk(client, data=b"x" * (MAX_VOICE_BYTES + 1)).status_code == 413
    pieces = iter([b"x" * MAX_VOICE_BYTES, b"x"])  # sent in pieces, without saying the size
    too_much = client.post("/assistant/voice", content=pieces, headers=OWNER)
    assert too_much.status_code == 413
    assert speech.recordings == []


def test_without_a_voice_the_written_answer_still_comes(
    client: TestClient, speech: FakeSpeech
) -> None:
    speech.silent = True
    body = talk(client).json()
    assert body["reply"]
    assert body["audio_url"] is None


def test_spoken_answers_are_forgotten() -> None:
    now = [0.0]
    replies = SpokenReplies(clock=lambda: now[0])
    first = replies.add("phone", b"1")
    assert replies.get(first, "phone") == b"1"
    now[0] = KEEP_SECONDS + 1
    assert replies.get(first, "phone") is None
    ids = [replies.add("phone", b"x") for _ in range(KEEP_COUNT + 1)]
    assert replies.get(ids[0], "phone") is None
    assert replies.get(ids[-1], "phone") == b"x"


def test_what_is_read_aloud() -> None:
    assert spoken("Close Notepad.exe (PID 7) on legion?") == "Close Notepad on legion?"
    long_answer = "Your laptop is busy. " + "Another app is running. " * 40
    assert spoken(long_answer).startswith("Your laptop is busy. Another app")
    assert len(spoken(long_answer)) <= MAX_SPOKEN
    assert len(spoken("x" * 2000)) == MAX_SPOKEN  # no sentence end to stop at


def test_loading_whisper_never_goes_online(monkeypatch: pytest.MonkeyPatch) -> None:
    asked: dict[str, object] = {}

    def missing_model(_name: str, **options: object) -> None:
        asked.update(options)
        raise FileNotFoundError("not in the cache")

    package = SimpleNamespace(WhisperModel=missing_model)
    monkeypatch.setitem(sys.modules, "faster_whisper", package)
    with pytest.raises(SpeechError, match="download_models"):
        SpeechEngine(Settings(_env_file=None)).transcribe(b"sound")
    assert asked["local_files_only"] is True

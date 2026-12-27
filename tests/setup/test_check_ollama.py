"""Tests for scripts/setup/check_ollama.py. Ollama is faked, so these run without a GPU."""

import json
from collections.abc import Callable

import httpx
import pytest

from scripts.setup import check_ollama
from scripts.setup.check_ollama import OllamaCheckError, ask_ollama

Handler = Callable[[httpx.Request], httpx.Response]


def make_client(handler: Handler) -> httpx.Client:
    return httpx.Client(base_url="http://ollama.test", transport=httpx.MockTransport(handler))


def test_ask_ollama_parses_reply_and_speed() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        assert request.url.path == "/api/generate"
        assert body == {"model": "qwen2.5:3b", "prompt": "hi", "stream": False}
        return httpx.Response(
            200,
            json={
                "model": "qwen2.5:3b",
                "response": "  Hello!  ",
                "eval_count": 40,
                "eval_duration": 2_000_000_000,  # 2 s in nanoseconds
                "load_duration": 500_000_000,
            },
        )

    result = ask_ollama(make_client(handler), "qwen2.5:3b", "hi")

    assert result.model == "qwen2.5:3b"
    assert result.reply == "Hello!"
    assert result.tokens_per_second == pytest.approx(20.0)
    assert result.load_seconds == pytest.approx(0.5)
    assert result.seconds >= 0


def test_missing_model_tells_you_to_pull_it() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"error": "model 'qwen2.5:3b' not found"})

    with pytest.raises(OllamaCheckError, match="ollama pull qwen2.5:3b"):
        ask_ollama(make_client(handler), "qwen2.5:3b", "hi")


def test_ollama_not_running_gives_clear_message() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(OllamaCheckError, match="Is it running"):
        ask_ollama(make_client(handler), "qwen2.5:3b", "hi")


def test_main_exits_with_1_and_prints_error(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def fail(*_args: object) -> None:
        raise OllamaCheckError("Cannot reach Ollama")

    monkeypatch.setattr(check_ollama, "ask_ollama", fail)

    assert check_ollama.main([]) == 1
    assert "ERROR: Cannot reach Ollama" in capsys.readouterr().err

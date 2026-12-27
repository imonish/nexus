"""Tests for scripts/setup/model_checks.py and scripts/setup/check_models.py.

Ollama is faked; no model is loaded.
"""

import json
from pathlib import Path

import httpx
import pytest

from hub.config import Settings
from scripts.setup.check_models import Check, run_check
from scripts.setup.model_checks import (
    GB,
    Context,
    Outcome,
    ollama_check,
    ollama_memory,
    reply_contains,
    tagged,
)


def fake_ollama(loaded: list[dict], generate_status: int = 200) -> httpx.Client:
    """A fake Ollama: /api/ps lists `loaded`, /api/generate answers "Ready."."""

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/ps":
            return httpx.Response(200, json={"models": loaded})
        body = json.loads(request.content)
        if body.get("keep_alive") == 0:  # an unload request
            return httpx.Response(200, json={"done": True})
        if generate_status != 200:
            return httpx.Response(generate_status, json={"error": "model not found"})
        return httpx.Response(200, json={"model": body["model"], "response": "Ready."})

    return httpx.Client(base_url="http://ollama.test", transport=httpx.MockTransport(handler))


def make_context(client: httpx.Client, tmp_path: Path) -> Context:
    return Context(settings=Settings(_env_file=None), client=client, workdir=tmp_path)


def test_tagged_adds_latest_only_when_missing() -> None:
    assert tagged("moondream") == "moondream:latest"
    assert tagged("qwen2.5:3b") == "qwen2.5:3b"


def test_reply_contains_matches_whole_words_only() -> None:
    judge = reply_contains("red")

    assert judge({"response": "Red."}) == (True, "Red.")
    assert judge({"response": "A blue circle, centered on white."})[0] is False
    assert judge({"response": ""}) == (False, "(empty reply)")


def test_ollama_memory_reports_vram_and_cpu_share() -> None:
    client = fake_ollama([{"name": "qwen2.5vl:3b", "size": 4 * GB, "size_vram": 3 * GB}])

    vram_gb, cpu_share = ollama_memory(client, "qwen2.5vl:3b")

    assert vram_gb == pytest.approx(3.0)
    assert cpu_share == pytest.approx(0.25)


def test_ollama_check_passes_when_reply_matches(tmp_path: Path) -> None:
    client = fake_ollama([{"name": "qwen2.5:3b", "size": 2 * GB, "size_vram": 2 * GB}])
    ctx = make_context(client, tmp_path)

    outcome = ollama_check(
        ctx,
        model="qwen2.5:3b",
        endpoint="/api/generate",
        payload={"prompt": "Reply with exactly one word: ready", "stream": False},
        judge=reply_contains("ready"),
    )

    assert outcome.ok
    assert outcome.vram_gb == pytest.approx(2.0)
    assert outcome.cpu_share == pytest.approx(0.0)


def test_ollama_check_tells_you_to_pull_a_missing_model(tmp_path: Path) -> None:
    ctx = make_context(fake_ollama([], generate_status=404), tmp_path)

    outcome = ollama_check(
        ctx,
        model="moondream",
        endpoint="/api/generate",
        payload={"prompt": "hi", "stream": False},
        judge=reply_contains("hi"),
    )

    assert not outcome.ok
    assert "ollama pull moondream" in outcome.detail


def test_run_check_turns_exceptions_into_failures(tmp_path: Path) -> None:
    def broken(_ctx: Context) -> Outcome:
        raise RuntimeError("CUDA out of memory")

    result = run_check(
        Check("vision", "qwen2.5vl:3b", broken), make_context(fake_ollama([]), tmp_path)
    )

    assert not result.ok
    assert result.detail == "RuntimeError: CUDA out of memory"
    assert result.device == "GPU"

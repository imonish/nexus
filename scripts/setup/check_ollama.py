"""Check that Ollama is running and the brain model answers.

Usage (from the repo root, with the venv's Python):
    python scripts/setup/check_ollama.py
    python scripts/setup/check_ollama.py --prompt "Say hello in five words"
    python scripts/setup/check_ollama.py --model llama3.2:3b

Exit code 0 = the model answered, 1 = something is wrong (the message says what).
"""

import argparse
import sys
import time
from pathlib import Path

import httpx
from pydantic import BaseModel

# `python scripts/setup/check_ollama.py` puts scripts/ on the import path, not the
# repo root, so add the root to be able to import the shared hub config.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from hub.config import get_settings  # noqa: E402

DEFAULT_PROMPT = "In one short sentence, what can a local AI assistant do for a student?"
# The first call also loads the model into VRAM, which can take a while.
TIMEOUT_SECONDS = 120.0
NANOSECONDS = 1_000_000_000


class OllamaReply(BaseModel):
    """What we measured from one call to Ollama's /api/generate."""

    model: str
    reply: str
    seconds: float
    load_seconds: float | None = None
    tokens_per_second: float | None = None


class OllamaCheckError(Exception):
    """A problem we can explain to the user in one line."""


def ask_ollama(client: httpx.Client, model: str, prompt: str) -> OllamaReply:
    """Send one non-streaming prompt and time the full round trip."""
    payload = {"model": model, "prompt": prompt, "stream": False}
    start = time.perf_counter()
    try:
        response = client.post("/api/generate", json=payload)
    except httpx.ConnectError as exc:
        raise OllamaCheckError(
            f"Cannot reach Ollama at {client.base_url}. Is it running? "
            "Open the Ollama app or run `ollama serve`, then try again."
        ) from exc
    except httpx.TimeoutException as exc:
        raise OllamaCheckError(
            f"Ollama did not answer within {TIMEOUT_SECONDS:.0f} s. "
            "Check `ollama ps` and the GPU with `nvidia-smi`."
        ) from exc
    seconds = time.perf_counter() - start

    if response.status_code == 404:
        raise OllamaCheckError(f"Model '{model}' is not pulled yet. Run: ollama pull {model}")
    if response.is_error:
        raise OllamaCheckError(
            f"Ollama returned HTTP {response.status_code}: {response.text[:200]}"
        )

    data = response.json()
    eval_count = data.get("eval_count")
    eval_duration = data.get("eval_duration")
    load_duration = data.get("load_duration")
    return OllamaReply(
        model=data.get("model", model),
        reply=str(data.get("response", "")).strip(),
        seconds=seconds,
        load_seconds=load_duration / NANOSECONDS if load_duration else None,
        tokens_per_second=(
            eval_count / (eval_duration / NANOSECONDS) if eval_count and eval_duration else None
        ),
    )


def main(argv: list[str] | None = None) -> int:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="Send a test prompt to the Nexus brain model.")
    parser.add_argument("--prompt", default=DEFAULT_PROMPT, help="prompt to send")
    parser.add_argument("--model", default=settings.brain_model, help="Ollama model name")
    args = parser.parse_args(argv)

    # Model replies can contain characters a Windows console cannot print.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")

    print(f"Asking {args.model} at {settings.ollama_url} ...")
    try:
        with httpx.Client(base_url=settings.ollama_url, timeout=TIMEOUT_SECONDS) as client:
            result = ask_ollama(client, args.model, args.prompt)
    except OllamaCheckError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    print(f"Model:         {result.model}")
    print(f"Response time: {result.seconds:.2f} s")
    if result.load_seconds is not None:
        print(f"  of which model load: {result.load_seconds:.2f} s (near 0 once it is warm)")
    if result.tokens_per_second is not None:
        print(f"Speed:         {result.tokens_per_second:.1f} tokens/s")
    print(f"Reply:         {result.reply}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

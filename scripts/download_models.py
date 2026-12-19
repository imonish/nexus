"""Download every AI model Nexus uses. The full list is in docs/models.md.

Where the weights go (never into the repo):
- Ollama models: Ollama's own store (%USERPROFILE%\\.ollama\\models)
- faster-whisper: the Hugging Face cache (%USERPROFILE%\\.cache\\huggingface)
- Piper voice: the folder of PIPER_VOICE (default %USERPROFILE%\\.cache\\piper)
- PaddleOCR: %USERPROFILE%\\.paddlex\\official_models
- openWakeWord: inside its package folder in .venv

Safe to re-run: anything already downloaded is skipped.

Usage (from the repo root, with Ollama running):
    .\\.venv\\Scripts\\python.exe scripts\\download_models.py
    .\\.venv\\Scripts\\python.exe scripts\\download_models.py --core   # skip backups and wake word
"""

import argparse
import sys
from collections.abc import Callable
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from hub.config import Settings, get_settings  # noqa: E402

BACKUP_OLLAMA_MODELS = ["qwen3:4b", "moondream"]
WAKE_WORDS = ["hey_jarvis"]  # pre-trained stand-in until a "Hey Nexus" model is trained

Step = tuple[str, Callable[[], str], bool]  # (name, action returning a short note, optional)


def pull_ollama(settings: Settings, model: str) -> str:
    # Pulling a model that is already present only checks its manifest, so it is quick.
    payload = {"model": model, "stream": False}
    response = httpx.post(f"{settings.ollama_url}/api/pull", json=payload, timeout=None)
    response.raise_for_status()
    return response.json().get("status", "done")


def download_whisper(settings: Settings) -> str:
    from faster_whisper.utils import download_model

    return download_model(settings.whisper_model)


def download_piper_voice(settings: Settings) -> str:
    from piper_tts.download_voices import download_voice

    voice = settings.piper_voice
    voice.parent.mkdir(parents=True, exist_ok=True)
    download_voice(voice.stem, voice.parent)
    return str(voice)


def download_ocr() -> str:
    from paddleocr import PaddleOCR

    # Creating the pipeline downloads the detection and recognition models.
    PaddleOCR(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        enable_mkldnn=False,  # PaddlePaddle 3.3 oneDNN bug on Windows, see docs/models.md
    )
    return str(Path.home() / ".paddlex" / "official_models")


def download_wake_words() -> str:
    import openwakeword.utils

    openwakeword.utils.download_models(WAKE_WORDS)
    return ", ".join(WAKE_WORDS)


def build_steps(settings: Settings) -> list[Step]:
    steps: list[Step] = [
        (f"ollama {m}", lambda m=m: pull_ollama(settings, m), False)
        for m in (settings.brain_model, settings.embed_model, settings.vision_model)
    ]
    steps += [
        (f"whisper {settings.whisper_model}", lambda: download_whisper(settings), False),
        (f"piper {settings.piper_voice.stem}", lambda: download_piper_voice(settings), False),
        ("paddleocr", download_ocr, False),
        ("openwakeword", download_wake_words, True),
    ]
    steps += [
        (f"ollama {m}", lambda m=m: pull_ollama(settings, m), True) for m in BACKUP_OLLAMA_MODELS
    ]
    return steps


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Download the AI models Nexus uses.")
    parser.add_argument("--core", action="store_true", help="skip the optional and backup models")
    args = parser.parse_args(argv)

    failures = 0
    for name, action, optional in build_steps(get_settings()):
        if optional and args.core:
            continue
        print(f"Downloading {name} ...", flush=True)
        try:
            print(f"  OK: {action()}")
        except Exception as exc:  # keep going so one failure does not hide the others
            failures += 1
            print(f"  FAILED: {type(exc).__name__}: {exc}", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

"""Smoke-test every AI model Nexus uses, with time and VRAM per model.

Each check loads one model, gives it a tiny task with a known answer, records how
much VRAM it used and unloads it again. The checks themselves live in
scripts/model_checks.py; this file picks them, runs them and prints the table.

Usage (from the repo root):
    .\\.venv\\Scripts\\python.exe scripts\\check_models.py
    .\\.venv\\Scripts\\python.exe scripts\\check_models.py --core
    .\\.venv\\Scripts\\python.exe scripts\\check_models.py --only brain vision

Exit code 0 = every selected check passed, 1 = at least one failed.
"""

import argparse
import sys
import tempfile
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from hub.config import Settings, get_settings  # noqa: E402
from scripts.model_checks import (  # noqa: E402
    VISION_DESCRIBE,
    WAKE_WORD,
    Context,
    Outcome,
    check_ocr,
    check_piper,
    check_wake_word,
    check_whisper,
    embed_check,
    shorten,
    text_check,
    vision_check,
)

TIMEOUT_SECONDS = 300.0  # a cold load of the vision model can take a while
BACKUP_BRAIN = "qwen3:4b"
BACKUP_VISION = "moondream"


class CheckResult(Outcome):
    name: str
    model: str
    device: str
    seconds: float


@dataclass(frozen=True)
class Check:
    name: str
    model: str
    run: Callable[[Context], Outcome]
    device: str = "GPU"
    optional: bool = False


def build_checks(s: Settings) -> list[Check]:
    return [
        Check("brain", s.brain_model, text_check(s.brain_model)),
        Check("embeddings", s.embed_model, embed_check(s.embed_model)),
        Check("vision", s.vision_model, vision_check(s.vision_model)),
        Check("speech-out", f"piper {s.piper_voice.stem}", check_piper, device="CPU"),
        Check(
            "speech-in",
            f"whisper {s.whisper_model} {s.whisper_compute_type}",
            check_whisper,
            device=s.whisper_device.upper(),
        ),
        Check("ocr", "PaddleOCR PP-OCRv6 medium", check_ocr, device="CPU"),
        Check(
            "wake-word",
            f"openWakeWord {WAKE_WORD}",
            check_wake_word,
            device="CPU",
            optional=True,
        ),
        # qwen3:4b reasons before every answer. With think=False that reasoning lands in
        # the reply; think=True makes Ollama return it separately, so the reply is clean.
        Check("backup-brain", BACKUP_BRAIN, text_check(BACKUP_BRAIN, think=True), optional=True),
        Check(
            "backup-vision",
            BACKUP_VISION,
            vision_check(BACKUP_VISION, prompt=VISION_DESCRIBE),
            optional=True,
        ),
    ]


def run_check(check: Check, ctx: Context) -> CheckResult:
    start = time.perf_counter()
    try:
        outcome = check.run(ctx)
    except Exception as exc:  # a smoke test reports every failure instead of stopping
        outcome = Outcome(ok=False, detail=shorten(f"{type(exc).__name__}: {exc}", 90))
    seconds = time.perf_counter() - start
    return CheckResult(
        name=check.name,
        model=check.model,
        device=check.device,
        seconds=seconds,
        **outcome.model_dump(),
    )


def memory_label(result: CheckResult) -> str:
    if result.device == "CPU":
        return "CPU only"
    if result.vram_gb is None:
        return "-"
    label = f"{result.vram_gb:.1f} GB"
    if result.cpu_share and result.cpu_share > 0.01:
        label += f" ({result.cpu_share:.0%} on CPU)"
    return label


def print_table(results: list[CheckResult]) -> None:
    print(f"\n{'Check':<14}{'Model':<30}{'Result':<8}{'Time':>8}  {'VRAM':<20}Detail")
    for r in results:
        status = "PASS" if r.ok else "FAIL"
        line = f"{r.name:<14}{r.model:<30}{status:<8}{r.seconds:>6.1f} s  {memory_label(r):<20}"
        print(line + r.detail)


def main(argv: list[str] | None = None) -> int:
    settings = get_settings()
    checks = build_checks(settings)
    parser = argparse.ArgumentParser(description="Smoke-test the AI models Nexus uses.")
    parser.add_argument("--only", nargs="+", choices=[c.name for c in checks], help="checks to run")
    parser.add_argument("--core", action="store_true", help="skip the optional and backup models")
    args = parser.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")

    selected = [c for c in checks if (not args.only or c.name in args.only)]
    if args.core:
        selected = [c for c in selected if not c.optional]

    results: list[CheckResult] = []
    with (
        httpx.Client(base_url=settings.ollama_url, timeout=TIMEOUT_SECONDS) as client,
        tempfile.TemporaryDirectory(prefix="nexus-check-") as workdir,
    ):
        ctx = Context(settings=settings, client=client, workdir=Path(workdir))
        for check in selected:
            print(f"Checking {check.name} ({check.model}) ...", flush=True)
            results.append(run_check(check, ctx))

    print_table(results)
    return 0 if all(r.ok for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())

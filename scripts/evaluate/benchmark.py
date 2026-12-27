"""How fast is Nexus on this computer, with its graphics card and without?

    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\benchmark.py
    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\benchmark.py --no-gpu
    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\benchmark.py --no-gpu --cores 4

It asks the real brain with the real tools, but about made-up devices, so nothing is opened or
closed. It needs the AI models (scripts\\setup\\download_models.py), not a running hub.

--no-gpu starts a second Ollama on its own port that cannot see the graphics card, and stops it at
the end. The normal one is left alone. --cores 4 uses only four processor cores, to get an idea of
a simpler computer. Results: docs/guides/computer.md.
"""

import argparse
import asyncio
import json
import os
import shutil
import statistics
import subprocess
import sys
import time
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # run as a plain script

import httpx
import psutil
from pydantic import BaseModel

from hub.brain import ollama
from hub.brain.agent import Brain
from hub.config import REPO_ROOT, Settings, get_settings
from hub.nightly.vram import VramMeter
from hub.readers import FoodTable, JsonModel, MealReader
from hub.readers.ocr import OcrProcess
from hub.readers.receipts import ReceiptReader
from hub.speech import SpeechEngine
from scripts.evaluate.eval_assistant import (
    CASES,
    Case,
    PretendHub,
    PretendMusic,
    PretendNotes,
    PretendRoutines,
    problems,
)

PORT = 11499  # for our own Ollama without the graphics card
NO_GPU = {  # every way Ollama has to find a graphics card
    "CUDA_VISIBLE_DEVICES": "-1",
    "HIP_VISIBLE_DEVICES": "-1",
    "ROCR_VISIBLE_DEVICES": "-1",
    "GGML_VK_VISIBLE_DEVICES": "-1",
    "OLLAMA_VULKAN": "0",
}
SENTENCES = ["Is my laptop charging?", "What uses the most memory?", "Open the calculator."]
PATIENCE = 300.0  # seconds: slow is a result, too
EVAL = REPO_ROOT / "data" / "eval"
STEPS = ("hear", "think", "speak", "photo", "receipt")


class Step(BaseModel):
    """One thing Nexus does, in seconds."""

    name: str
    times: list[float]
    note: str = ""

    @property
    def middle(self) -> float:
        return statistics.median(self.times)


class Report(BaseModel):
    computer: str
    memory_gb: float
    graphics: str
    cores: int
    steps: list[Step] = []
    vram_gb: float | None = None

    def step(self, name: str) -> Step | None:
        return next((step for step in self.steps if step.name == name), None)

    @property
    def spoken_question(self) -> float | None:
        """Hear, think and speak, one after the other: what the owner waits for."""
        parts = [self.step(name) for name in ("hear", "think", "speak")]
        return sum(part.middle for part in parts if part) if all(parts) else None


def verdict(seconds: float | None) -> str:
    """A spoken question in words. The limits are our own feeling, not a standard."""
    if seconds is None:
        return "not measured"
    if seconds <= 5:
        return "good: feels like a talk"
    if seconds <= 12:
        return "usable: a short wait"
    return "slow: fine for typing, not for talking"


def graphics_card() -> str:
    """The name and memory of the NVIDIA card, or an empty text."""
    query = ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"]
    try:
        found = subprocess.run(query, capture_output=True, text=True, timeout=20, check=True)
    except (OSError, subprocess.SubprocessError):
        return ""
    return found.stdout.strip().splitlines()[0] if found.stdout.strip() else ""


def processor() -> str:
    if sys.platform == "win32":
        import winreg

        path = r"HARDWARE\DESCRIPTION\System\CentralProcessor\0"
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, path) as key:
            return str(winreg.QueryValueEx(key, "ProcessorNameString")[0]).strip()
    return "unknown processor"


@contextmanager
def ollama_without_gpu() -> Iterator[str]:
    """Our own Ollama, blind to the graphics card. Gives its address, stops it afterwards."""
    program = shutil.which("ollama")
    if program is None:
        raise SystemExit("Ollama is not installed: https://ollama.com/download")
    url = f"http://127.0.0.1:{PORT}"
    server = subprocess.Popen(
        [program, "serve"],
        env={**os.environ, **NO_GPU, "OLLAMA_HOST": f"127.0.0.1:{PORT}"},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(100):
            try:
                httpx.get(f"{url}/api/version", timeout=1)
                break
            except httpx.HTTPError:
                time.sleep(0.2)
        else:
            raise SystemExit(f"The second Ollama did not start on port {PORT}")
        yield url
    finally:
        with psutil.Process(server.pid).oneshot():
            family = [*psutil.Process(server.pid).children(recursive=True)]
        for process in (*family, psutil.Process(server.pid)):
            process.terminate()
        server.wait(timeout=20)


def room_for(url: str, model: str) -> bool:
    """Is enough memory free to run this model on the processor? If not, Windows would crawl."""
    models = httpx.get(f"{url}/api/tags", timeout=10).json()["models"]
    size = next((m["size"] for m in models if m["name"].startswith(model)), 0)
    return psutil.virtual_memory().available > 1.4 * size


def share_on_gpu(url: str, model: str) -> float:
    """How much of a loaded model sits on the graphics card: 0 to 1."""
    loaded = httpx.get(f"{url}/api/ps", timeout=10).json()["models"]
    found = next((m for m in loaded if m["name"].startswith(model)), None)
    return found["size_vram"] / found["size"] if found and found["size"] else 0.0


async def clock(work: Callable[[], Awaitable[object]]) -> tuple[float, object]:
    started = time.perf_counter()
    result = await work()
    return time.perf_counter() - started, result


async def think(settings: Settings, count: int) -> Step:
    """Real questions from the test set, spread over all kinds of them."""
    cases = [Case.model_validate(c) for c in json.loads(CASES.read_text(encoding="utf-8"))]
    chat = ollama.OllamaChat(settings.ollama_url, settings.brain_model, PATIENCE)
    brain = Brain(chat)
    await chat.preload()
    times, right = [], 0
    try:
        for case in cases[:: max(1, len(cases) // count)][:count]:
            hub = PretendHub(case.swapped)
            others = (PretendMusic(), PretendNotes(), PretendRoutines())
            seconds, reply = await clock(lambda h=hub, c=case, o=others: brain.answer(h, *o, c.ask))
            times.append(seconds)
            right += not problems(case, reply)
    finally:
        await chat.close()
    on_card = share_on_gpu(settings.ollama_url, settings.brain_model)
    # The first question is the slowest: the model reads all its instructions, later it knows them.
    note = (
        f"{right} of {len(times)} right, the first took {times[0]:.1f} s, {on_card:.0%} on the card"
    )
    return Step(name="think", times=times, note=note)


async def talk(settings: Settings) -> list[Step]:
    """Speak three sentences, then hear them again."""
    engine = SpeechEngine(settings)
    await asyncio.to_thread(engine.preload)
    said = [await clock(lambda s=s: asyncio.to_thread(engine.speak, s)) for s in SENTENCES]
    heard = [await clock(lambda w=w: asyncio.to_thread(engine.transcribe, w)) for _, w in said]
    return [
        Step(name="hear", times=[seconds for seconds, _ in heard]),
        Step(name="speak", times=[seconds for seconds, _ in said]),
    ]


async def photo(settings: Settings, count: int) -> Step:
    """Name the food in a meal photo. This is the biggest model, so the brain makes room."""
    brain = ollama.OllamaChat(settings.ollama_url, settings.brain_model, PATIENCE)
    vision = JsonModel(settings.ollama_url, settings.vision_model, timeout=PATIENCE)
    reader = MealReader(vision, FoodTable())
    was_ready = share_on_gpu(settings.ollama_url, settings.brain_model) > 0
    await brain.unload()
    try:
        loading, _ = await clock(reader.load)
        meals = sorted((EVAL / "meals").glob("*.jpg"))[:count]
        times = [(await clock(lambda m=m: reader.read(m)))[0] for m in meals]
        on_card = share_on_gpu(settings.ollama_url, settings.vision_model)
        note = f"loads in {loading:.0f} s, {on_card:.0%} on the card"
        return Step(name="photo", times=times, note=note)
    finally:
        await reader.unload()
        await vision.close()
        if was_ready:  # a running hub uses the same Ollama and wants its brain back
            await brain.preload()
        await brain.close()


async def receipt(settings: Settings, count: int) -> Step:
    """Read a receipt: OCR on the processor, then the brain picks the shop, date and total."""
    brain = JsonModel(settings.ollama_url, settings.brain_model, stays=True, timeout=PATIENCE)
    reader = ReceiptReader(OcrProcess(), brain)
    try:
        loading, _ = await clock(reader.load)
        photos = sorted((EVAL / "receipts").glob("*.jpg"))[:count]
        times = [(await clock(lambda p=p: reader.read(p, date.today())))[0] for p in photos]
        return Step(name="receipt", times=times, note=f"loads in {loading:.0f} s")
    finally:
        await reader.unload()
        await brain.close()


async def measure(settings: Settings, args: argparse.Namespace) -> Report:
    report = Report(
        computer=processor(),
        memory_gb=round(psutil.virtual_memory().total / 1024**3, 1),
        graphics="switched off" if args.no_gpu else graphics_card() or "none",
        cores=args.cores or psutil.cpu_count(logical=False) or 1,
    )
    async with VramMeter() as meter:
        if {"hear", "speak"} & set(args.only):
            report.steps += await talk(settings)
        if "think" in args.only:
            report.steps.append(await think(settings, args.questions))
        if "receipt" in args.only:
            report.steps.append(await receipt(settings, 2))
        if "photo" in args.only:
            if args.no_gpu and not room_for(settings.ollama_url, settings.vision_model):
                print("Skipped the photo: not enough free memory for the vision model.")
            else:
                report.steps.append(await photo(settings, args.photos))
    if not args.no_gpu and meter.peak_mb:
        report.vram_gb = round(meter.peak_mb / 1024, 1)
    return report


def show(report: Report) -> None:
    print(f"{report.computer}, {report.cores} cores used, {report.memory_gb} GB of memory")
    print(f"Graphics card: {report.graphics}\n")
    for step in sorted(report.steps, key=lambda s: STEPS.index(s.name)):
        print(f"{step.name:<9}{step.middle:7.1f} s  {step.note}")
    if report.spoken_question is not None:
        waiting = report.spoken_question
        print(f"\nA spoken question takes {waiting:.1f} s. {verdict(waiting).capitalize()}.")
    if report.vram_gb:
        print(f"Most graphics memory in use: {report.vram_gb} GB")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--no-gpu", action="store_true", help="pretend there is no graphics card")
    parser.add_argument("--cores", type=int, help="use only this many processor cores")
    parser.add_argument("--only", nargs="+", choices=STEPS, default=list(STEPS))
    parser.add_argument("--questions", type=int, default=24)
    parser.add_argument("--photos", type=int, default=3)
    parser.add_argument("--json", type=Path, help="also write the result to this file")
    args = parser.parse_args()
    settings = get_settings()
    if args.cores:  # two threads per core on most computers; children inherit the limit
        psutil.Process().cpu_affinity(list(range(args.cores * 2)))
        ollama.OPTIONS["num_thread"] = args.cores
    if args.no_gpu:
        with ollama_without_gpu() as url:
            settings = settings.model_copy(update={"ollama_url": url, "whisper_device": "cpu"})
            report = asyncio.run(measure(settings, args))
    else:
        report = asyncio.run(measure(settings, args))
    show(report)
    if args.json:
        args.json.write_text(report.model_dump_json(indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()

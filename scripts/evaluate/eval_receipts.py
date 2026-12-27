"""Score receipt reading on the 20 test receipts (NX-1403): % of fields that are right.

    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\eval_receipts.py

It uses the real OCR and the real brain. Two receipts are read at a time, so it takes two minutes
instead of four. Your own receipts work too: put the photos and an answers.json in a folder that
git ignores and use --folder.
"""

import argparse
import asyncio
import json
import sys
import time
from datetime import date
from difflib import SequenceMatcher
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # run as a plain script

from pydantic import BaseModel

from hub.config import REPO_ROOT, get_settings
from hub.readers import JsonModel, OcrProcess, ReceiptReader
from hub.readers.model import Unreadable
from hub.readers.photos import small_jpeg
from hub.readers.receipts import LONGEST_SIDE
from mcp_servers.receipt import Receipt

FOLDER = REPO_ROOT / "data" / "eval" / "receipts"
FIELDS = ("amount", "date", "merchant", "category")
READERS = 2


class Answer(BaseModel):
    photo: str
    merchant: str
    amount: float
    date: date
    category: str


def is_right(field: str, right: Answer, got: Receipt) -> bool:
    if field == "merchant":  # one letter read wrong is still the same shop
        names = (right.merchant.lower(), got.merchant.lower())
        return SequenceMatcher(None, *names).ratio() >= 0.85
    return getattr(right, field) == getattr(got, field)


async def read_texts(answers: list[Answer], folder: Path) -> dict[str, list[str]]:
    waiting = list(answers)
    texts: dict[str, list[str]] = {}

    async def work() -> None:
        ocr = OcrProcess()
        await ocr.start()
        while waiting:
            photo = waiting.pop(0).photo
            texts[photo] = await ocr.read(small_jpeg(folder / photo, LONGEST_SIDE))
        await ocr.stop()

    await asyncio.gather(*(work() for _ in range(READERS)))
    return texts


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--folder", type=Path, default=FOLDER)
    parser.add_argument("--texts", type=Path, help="keep the OCR text here for the next run")
    parser.add_argument("--show", action="store_true", help="print the text of wrong receipts")
    args = parser.parse_args()
    listed = json.loads((args.folder / "answers.json").read_text("utf-8"))
    answers = [Answer.model_validate(entry) for entry in listed]
    settings = get_settings()
    brain = JsonModel(settings.ollama_url, settings.brain_model, stays=True)
    reader = ReceiptReader(OcrProcess(), brain)

    started = time.perf_counter()
    if args.texts and args.texts.is_file():
        texts = json.loads(args.texts.read_text("utf-8"))
    else:
        texts = await read_texts(answers, args.folder)
    if args.texts:
        args.texts.write_text(json.dumps(texts), "utf-8")
    ocr_seconds = time.perf_counter() - started
    right = dict.fromkeys(FIELDS, 0)
    perfect = 0
    started = time.perf_counter()
    for answer in answers:
        try:
            got = await reader.understand(texts[answer.photo], date.today())
        except Unreadable as exc:
            print(f"{answer.photo}: {exc}")
            continue
        wrong = [field for field in FIELDS if not is_right(field, answer, got)]
        for field in FIELDS:
            right[field] += field not in wrong
        perfect += not wrong
        for field in wrong:
            found, wanted = getattr(got, field), getattr(answer, field)
            print(f"{answer.photo}: {field} {found!s}, not {wanted!s}")
        if wrong and args.show:
            print("   " + "\n   ".join(texts[answer.photo]))
    brain_seconds = time.perf_counter() - started
    await brain.close()

    count, total = len(answers), sum(right.values())
    for field in FIELDS:
        print(f"{field:<9} {right[field]}/{count}")
    share = 100 * total / (count * len(FIELDS))
    print(
        f"Fields right: {total}/{count * len(FIELDS)} ({share:.0f}%), all four: {perfect}/{count}"
    )
    print(f"OCR {ocr_seconds:.0f} s, {READERS} at a time; brain {brain_seconds / count:.1f} s each")


if __name__ == "__main__":
    asyncio.run(main())

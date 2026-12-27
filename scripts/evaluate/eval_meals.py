"""Score meal reading on test photos (NX-1404): the right foods, and the calorie error.

    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\eval_meals.py

The folder needs the photos and an answers.json: a list of
{"photo": "idli.jpg", "foods": [{"name": "Idli", "quantity": 2}]}, written by a person who looked at
the photo. "kcal" can be added when the real calories are known (weighed, or from a packet).
Without it, the right foods are looked up in our own table. The error then shows how well the
photo was read, not how good the table is.

To improve the reader, look only at "--part practice" (every second photo), then score
"--part test": a fix that only fits the photos you looked at shows up as a gap between the two.

The vision model needs the GPU for itself, so the brain is away for about a minute.
"""

import argparse
import asyncio
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # run as a plain script

from pydantic import BaseModel, Field

from hub.config import REPO_ROOT, get_settings
from hub.nightly.vram import VramMeter
from hub.readers import FoodTable, JsonModel, MealReader
from hub.readers.model import Unreadable
from hub.readers.nutrition import simple
from mcp_servers.vision import Meal, SeenFood

FOLDER = REPO_ROOT / "data" / "eval" / "meals"


class RightFood(BaseModel):
    name: str
    quantity: float = 1


class Answer(BaseModel):
    photo: str
    foods: list[RightFood] = Field(min_length=1)
    kcal: int | None = None


class Score(BaseModel):
    found: int
    missed: list[str]
    extra: list[str]
    kcal_right: float
    kcal_got: float
    in_range: bool

    @property
    def error(self) -> float:
        """How far off the calories are, as a share of the right ones."""
        return abs(self.kcal_got - self.kcal_right) / self.kcal_right


def part_of(answers: list[Answer], part: str) -> list[Answer]:
    """Every second photo for practice, the others for the test, so both have the same dishes."""
    return {"all": answers, "practice": answers[::2], "test": answers[1::2]}[part]


def score(right: Answer, got: Meal | None, table: FoodTable) -> Score:
    """Two names are the same food when the table has one row for both (idly, idli)."""

    def key(name: str) -> str:
        row = table.find(name)
        return row.name if row else simple(name)

    wanted = {key(food.name): food.name for food in right.foods}
    seen = {key(food.name): food.name for food in got.foods} if got else {}
    low, high = table.calories(
        [SeenFood(name=food.name, quantity=food.quantity, portion="") for food in right.foods]
    )
    kcal = float(right.kcal or (low + high) / 2)
    return Score(
        found=len(wanted.keys() & seen.keys()),
        missed=[name for food, name in wanted.items() if food not in seen],
        extra=[name for food, name in seen.items() if food not in wanted],
        kcal_right=kcal,
        kcal_got=(got.kcal_min + got.kcal_max) / 2 if got else 0,
        in_range=bool(got) and got.kcal_min <= kcal <= got.kcal_max,
    )


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--folder", type=Path, default=FOLDER)
    parser.add_argument("--part", choices=["all", "practice", "test"], default="all")
    parser.add_argument("--model", help="another vision model in Ollama, to compare")
    args = parser.parse_args()
    listed = json.loads((args.folder / "answers.json").read_text("utf-8"))
    answers = part_of([Answer.model_validate(entry) for entry in listed], args.part)
    settings = get_settings()
    table = FoodTable()
    reader = MealReader(JsonModel(settings.ollama_url, args.model or settings.vision_model), table)
    scores: list[Score] = []
    try:
        async with VramMeter() as meter:
            started = time.perf_counter()
            await reader.load()
            loading = time.perf_counter() - started
            started = time.perf_counter()
            for answer in answers:
                try:
                    meal = await reader.read(args.folder / answer.photo)
                except Unreadable:
                    meal = None
                result = score(answer, meal, table)
                scores.append(result)
                seen = (
                    ", ".join(f"{food.name} ({food.portion})" for food in meal.foods)
                    if meal
                    else "-"
                )
                print(
                    f"{answer.photo}: {seen} | missed {result.missed or 'nothing'}, extra "
                    f"{result.extra or 'nothing'} | {result.kcal_got:.0f} kcal, right "
                    f"{result.kcal_right:.0f} ({result.error:.0%} off)"
                )
            seconds = (time.perf_counter() - started) / len(answers)
    finally:
        await reader.unload()
        await reader.vision.close()

    count = len(scores)
    found, foods = sum(s.found for s in scores), sum(len(a.foods) for a in answers)
    errors = sorted(s.error for s in scores)
    extra = sum(len(s.extra) for s in scores)
    average, middle = sum(errors) / count, errors[count // 2]
    print(f"Foods found: {found}/{foods} ({found / foods:.0%}), extra: {extra}")
    print(f"Calorie error: {average:.0%} on average, {middle:.0%} in the middle")
    print(f"Right calories inside the range: {sum(s.in_range for s in scores)}/{count}")
    print(f"{reader.model}: loads in {loading:.1f} s, {seconds:.1f} s for each photo")
    print(f"Most GPU memory in use: {(meter.peak_mb or 0) / 1024:.1f} GB")


if __name__ == "__main__":
    asyncio.run(main())

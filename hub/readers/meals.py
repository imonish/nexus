"""A meal photo -> the foods and how much of each (NX-1302), with a small vision model.

This model needs the GPU memory for itself, so it is loaded only for the nightly batch, while the
brain is out (hub/nightly/batch.py).
"""

from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from hub.readers.model import JsonModel, Unreadable
from hub.readers.nutrition import FoodTable
from hub.readers.photos import small_jpeg
from mcp_servers.vision import Meal, SeenFood

LONGEST_SIDE = 1024  # enough to tell dishes apart; every extra pixel costs GPU memory
MAX_FOODS = 12

QUESTION = """This photo shows a meal, probably Indian food. List every food and drink you can see.
- name: the usual name of the dish, for example idli, sambar, chapati, dal, rice, masala dosa.
- quantity: how many. Count things such as idli, chapati, vada or eggs. For rice, curry, dal or
  a drink: how many bowls, plates, cups or glasses, usually 1.
- unit: piece, bowl, plate, cup or glass.
List each food once. Do not list plates, spoons or tables. If there is no food, give an empty list.
"""


class Food(BaseModel):
    name: str
    quantity: float
    unit: Literal["piece", "bowl", "plate", "cup", "glass"]


class Foods(BaseModel):
    foods: list[Food] = Field(max_length=MAX_FOODS)


def portion(quantity: float, unit: str) -> str:
    """2, "piece" -> "2 pieces"."""
    ending = "" if quantity <= 1 else "es" if unit == "glass" else "s"
    return f"{quantity:g} {unit}{ending}"


def tidy(foods: list[Food]) -> list[SeenFood]:
    """One line per food, with a quantity that a person can eat."""
    seen: dict[str, SeenFood] = {}
    for food in foods:
        name = " ".join(food.name.split())[:80]
        if not name or food.quantity <= 0 or name.lower() in seen:
            continue
        quantity = min(max(round(food.quantity * 2) / 2, 0.5), 12)
        seen[name.lower()] = SeenFood(
            name=name[0].upper() + name[1:], quantity=quantity, portion=portion(quantity, food.unit)
        )
    return list(seen.values())


class MealReader:
    def __init__(self, vision: JsonModel, table: FoodTable) -> None:
        self.vision, self.table = vision, table
        self.model = vision.model

    async def load(self) -> None:
        await self.vision.load()

    async def unload(self) -> None:
        await self.vision.unload()

    async def read(self, photo: Path) -> Meal:
        answer = await self.vision.ask(QUESTION, Foods, small_jpeg(photo, LONGEST_SIDE))
        foods = tidy(answer.foods)
        if not foods:
            raise Unreadable("There is no food in this photo")
        low, high = self.table.calories(foods)
        return Meal(foods=foods, kcal_min=low, kcal_max=high)

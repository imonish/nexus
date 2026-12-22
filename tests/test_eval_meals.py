"""The scoring of the meal test (NX-1404), without a model."""

import json
import re

import pytest

from hub.config import REPO_ROOT
from hub.readers import FoodTable
from mcp_servers.vision import Meal, SeenFood
from scripts.eval_meals import Answer, score

TABLE = FoodTable()
RIGHT = Answer(photo="a.jpg", foods=[{"name": "Idli", "quantity": 2}, {"name": "Sambar"}])


def meal(*foods: tuple[str, float]) -> Meal:
    seen = [SeenFood(name=name, quantity=n, portion="") for name, n in foods]
    low, high = TABLE.calories(seen)
    return Meal(foods=seen, kcal_min=low, kcal_max=high)


def test_another_spelling_is_the_same_food() -> None:
    result = score(RIGHT, meal(("Idly", 2), ("Sambhar", 1)), TABLE)
    assert (result.found, result.missed, result.extra) == (2, [], [])
    assert result.error == 0 and result.in_range


def test_missed_and_extra_foods_change_the_calories() -> None:
    result = score(RIGHT, meal(("Idli", 2), ("Samosa", 2)), TABLE)
    assert (result.found, result.missed, result.extra) == (1, ["Sambar"], ["Samosa"])
    assert result.error > 0.5 and not result.in_range


def test_a_meal_that_was_not_read_is_all_wrong() -> None:
    result = score(RIGHT, None, TABLE)
    assert result.found == 0 and not result.in_range
    assert result.error == pytest.approx(1)


def test_known_calories_win_over_the_table() -> None:
    weighed = RIGHT.model_copy(update={"kcal": 400})
    assert score(weighed, meal(("Idli", 2), ("Sambar", 1)), TABLE).kcal_right == 400


def test_every_test_photo_names_its_source_and_a_free_licence() -> None:
    sources = json.loads((REPO_ROOT / "data/eval/meals/sources.json").read_text("utf-8"))
    assert len({source["photo"] for source in sources}) == 20
    for source in sources:
        assert source["license"].startswith(("CC", "Public"))
        assert source["page"].startswith("https://commons.wikimedia.org/")
        assert re.match(r"https://\w+\.wikimedia\.org/\S+$", source["url"])

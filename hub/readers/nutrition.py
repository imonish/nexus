"""From foods to a range of calories (NX-1303), with the table data/nutrition_in.csv.

A photo does not show the oil in a curry or how deep a bowl is, so one exact number would be a
lie. Each food has a low and a high value for one usual serving, and we add them up.
"""

import csv
import re
from dataclasses import dataclass
from difflib import get_close_matches
from pathlib import Path

from hub.config import REPO_ROOT
from mcp_servers.vision import SeenFood

TABLE = REPO_ROOT / "data" / "nutrition_in.csv"
# One serving of something that the table does not know: wide, because we do not know.
UNKNOWN = (80, 400)
MAX_SERVINGS = 12
# Words that say how it looks or was made, not what it is.
FILLER = re.compile(
    r"\b(a|of|with|fresh|hot|small|large|big|medium|some|homemade|cooked|indian|served|sliced?s?"
    r"|pieces?|bowls?|plates?|cups?|glass(es)?)\b"
)


@dataclass(frozen=True)
class FoodRow:
    name: str
    unit: str
    kcal_min: int
    kcal_max: int


def simple(name: str) -> str:
    """ "Fresh Chapatis (2)" -> "chapati": what we compare."""
    words = FILLER.sub(" ", re.sub(r"[^a-z ]", " ", name.lower())).split()
    # The plural: dosas, but also tomatoes.
    return " ".join(
        re.sub(r"(?<=o)es$|(?<=[^s])s$", "", word) if len(word) > 3 else word for word in words
    )


class FoodTable:
    def __init__(self, path: Path = TABLE) -> None:
        self.rows: dict[str, FoodRow] = {}
        with path.open(encoding="utf-8", newline="") as file:
            for line in csv.DictReader(file):
                row = FoodRow(
                    line["name"], line["unit"], int(line["kcal_min"]), int(line["kcal_max"])
                )
                for name in [row.name, *line["also"].split(";")]:
                    if name.strip():
                        self.rows[simple(name)] = row

    def find(self, name: str) -> FoodRow | None:
        """The same name, else a small spelling mistake, else the last known name inside it."""
        wanted = simple(name)
        if wanted in self.rows:
            return self.rows[wanted]
        if close := get_close_matches(wanted, self.rows, n=1, cutoff=0.85):
            return self.rows[close[0]]
        inside = [known for known in self.rows if re.search(rf"\b{re.escape(known)}\b", wanted)]
        if not inside:
            return None
        # "Chocolate cake" is a cake: in English the last word says what it is.
        ends = {known: wanted.rfind(known) + len(known) for known in inside}
        return self.rows[max(inside, key=lambda known: (ends[known], len(known)))]

    def calories(self, foods: list[SeenFood]) -> tuple[int, int]:
        low = high = 0.0
        for food in foods:
            row = self.find(food.name)
            if row is None:  # one serving: we do not know how big one piece of it is
                low, high = low + UNKNOWN[0], high + UNKNOWN[1]
                continue
            servings = min(food.quantity, MAX_SERVINGS)
            low += servings * row.kcal_min
            high += servings * row.kcal_max
        return round(low / 10) * 10, round(high / 10) * 10

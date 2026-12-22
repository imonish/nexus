"""Tests for reading receipts (NX-1301), meals (NX-1302) and calories (NX-1303), without models."""

import json
import math
from datetime import date
from pathlib import Path

import httpx
import pytest
from PIL import Image

from hub.readers import FoodTable, JsonModel, MealReader, ReaderUnavailable, ReceiptReader
from hub.readers.meals import portion
from hub.readers.model import Unreadable
from hub.readers.nutrition import UNKNOWN
from hub.readers.ocr import rows
from hub.readers.photos import small_jpeg
from hub.readers.receipts import amounts, dates, pick_date, pick_merchant, pick_total
from mcp_servers.vision import SeenFood

pytestmark = pytest.mark.anyio  # for the async tests; tests/conftest.py says: asyncio
TODAY = date(2026, 12, 23)
RECEIPT = [
    "ANNAPURNA TIFFIN ROOM",
    "Ph: 9481782371  GSTIN: 33ABCDE5353F1Z6",
    "Bill No: 49035  Date: 05-12-26",
    "Idli Set x2  1,120.00",
    "Sub Total  1,120.00",
    "CGST 2.5%  28.00",
    "GRAND TOTAL  1,176.00",
    "Cash  2,000.00",
    "Change  824.00",
    "Total Items: 2",
]


def ollama(*answers: object, requests: list[dict] | None = None) -> JsonModel:
    """A pretend Ollama that says these things, one after the other."""
    left = list(answers)

    def reply(request: httpx.Request) -> httpx.Response:
        if requests is not None:
            requests.append(json.loads(request.content))
        answer = left.pop(0)
        if isinstance(answer, int):
            return httpx.Response(answer)
        content = answer if isinstance(answer, str) else json.dumps(answer)
        return httpx.Response(200, json={"message": {"content": content}})

    return JsonModel("http://ollama", "tiny", transport=httpx.MockTransport(reply))


class PretendOcr:
    name = "ocr"

    def __init__(self, lines: list[str]) -> None:
        self.lines = lines

    async def start(self) -> None: ...

    async def stop(self) -> None: ...

    async def read(self, _jpeg: bytes) -> list[str]:
        return self.lines


@pytest.fixture
def photo(tmp_path: Path) -> Path:
    path = tmp_path / "photo.jpg"
    Image.new("RGB", (400, 200), "white").save(path)
    return path


# ---- receipts ----------------------------------------------------------------


def said(**changes: str) -> dict[str, str]:
    fields = {"merchant": "Annapurna Tiffin Room", "total": "1,176.00", "date": "05-12-26"}
    return {**fields, "category": "Food & drinks", **changes}


async def test_a_receipt_becomes_four_fields(photo: Path) -> None:
    reader = ReceiptReader(PretendOcr(RECEIPT), ollama(said()))
    receipt = await reader.read(photo, TODAY)
    assert receipt.model_dump() == {
        "merchant": "Annapurna Tiffin Room",
        "amount": 1176.0,
        "currency": "INR",
        "date": date(2026, 12, 5),
        "category": "Food & drinks",
    }


async def test_what_the_model_makes_up_is_not_believed(photo: Path) -> None:
    lies = said(merchant="Pizza Palace", total="2,000.00", date="01-01-20")
    receipt = await ReceiptReader(PretendOcr(RECEIPT), ollama(lies)).read(photo, TODAY)
    assert (receipt.amount, receipt.date) == (1176.0, date(2026, 12, 5))
    assert receipt.merchant == "Annapurna Tiffin Room"


async def test_the_apps_word_for_utilities_is_bills(photo: Path) -> None:
    model = ollama(said(category="Phone, power or rent"))
    receipt = await ReceiptReader(PretendOcr(RECEIPT), model).read(photo, TODAY)
    assert receipt.category == "Bills"


async def test_without_a_total_it_is_not_a_receipt(photo: Path) -> None:
    model = ollama(said(total="500"))
    with pytest.raises(Unreadable):
        await ReceiptReader(PretendOcr(["A page of a book"]), model).read(photo, TODAY)


def test_only_money_counts_as_an_amount() -> None:
    assert amounts("Total Rs. 1,24,500.50") == [124500.5]
    assert amounts("Milk 1L  ₹54") == [54.0]
    assert amounts("Date 05/12/2026 11:47") == []


@pytest.mark.parametrize(
    ("claimed", "lines", "total"),
    [
        ("500", ["Net Amount  337.00", "Cash  500.00"], 337.0),  # the model took the cash
        ("330.00", ["Total  330.00", "Tax  14.00", "Grand Total  344.00"], 330.0),
        ("", ["Total  330.00", "Grand Total  344.00", "Total GST  14.00"], 344.0),
        ("", ["AMOUNT PAYABLE", "₹ 89.50"], 89.5),  # printed below
        ("120.00", ["Parking 2 hrs  120.00"], 120.0),  # no "total" at all
        ("380.00", ["Parking  120.00", "Change  380.00"], None),
    ],
)
def test_the_printed_total_wins(claimed: str, lines: list[str], total: float | None) -> None:
    assert pick_total(claimed, lines) == total


def test_dates_the_way_india_writes_them() -> None:
    text = "05/12/2026, 5-12-26, 05 Dec 2026, 5-Dec-26, 2026-12-05, 05.12.2026"
    assert dates(text) == [date(2026, 12, 5)] * 6
    assert dates("32/13/2026") == []
    assert pick_date("", "no date here", TODAY) == TODAY
    assert pick_date("", "Best before 05/12/2027  Date 20/12/2026", TODAY) == date(2026, 12, 20)


def test_a_misread_letter_keeps_the_shop() -> None:
    assert pick_merchant("Green Leaf Supermarket", ["GREEN LEAF SUPERMARKFT"]) == (
        "Green Leaf Supermarket"
    )
    assert pick_merchant("", ["**", "BOOK NOOK"]) == "Book Nook"


def test_rows_of_a_slanted_photo() -> None:
    """At 5 degrees the right side of a line is lower than the left side of the next one."""

    def piece(text: str, x: float, y: float, width: float) -> tuple[str, list[tuple[float, float]]]:
        angle = math.radians(5)
        corners = [(x, y), (x + width, y), (x + width, y + 24), (x, y + 24)]
        return text, [
            (a * math.cos(angle) - b * math.sin(angle), a * math.sin(angle) + b * math.cos(angle))
            for a, b in corners
        ]

    pieces = [
        piece("Sub Total", 30, 100, 110),
        piece("TOTAL", 30, 136, 90),
        piece("199.00", 480, 100, 80),
        piece("208.00", 480, 136, 80),
    ]
    assert rows(pieces) == ["Sub Total  199.00", "TOTAL  208.00"]
    assert rows([]) == []


# ---- meals -------------------------------------------------------------------


async def test_a_meal_becomes_foods_and_a_range(photo: Path) -> None:
    requests: list[dict] = []
    foods = [
        {"name": "idli", "quantity": 3, "unit": "piece"},
        {"name": "Idli", "quantity": 1, "unit": "plate"},  # listed twice
        {"name": "sambar", "quantity": 1, "unit": "bowl"},
        {"name": "spoon", "quantity": 0, "unit": "piece"},
    ]
    meal = await MealReader(ollama({"foods": foods}, requests=requests), FoodTable()).read(photo)
    assert [(food.name, food.portion) for food in meal.foods] == [
        ("Idli", "3 pieces"),
        ("Sambar", "1 bowl"),
    ]
    assert (meal.kcal_min, meal.kcal_max) == (190, 380)  # 3 x 40..75 + 70..150, to tens
    assert requests[0]["messages"][0]["images"]
    assert requests[0]["format"]["properties"]["foods"]


async def test_slices_are_not_bowls(photo: Path) -> None:
    """Eight slices of tomato were once counted as eight servings (NX-1404)."""
    foods = [
        {"name": "tomato", "quantity": 8, "unit": "piece"},
        {"name": "poha", "quantity": 1, "unit": "piece"},
        {"name": "jalebi", "quantity": 2, "unit": "piece"},
        {"name": "rice", "quantity": 2, "unit": "bowl"},
    ]
    meal = await MealReader(ollama({"foods": foods}), FoodTable()).read(photo)
    portions = [food.portion for food in meal.foods]
    assert portions == ["1 bowl", "1 bowl", "2 pieces", "2 bowls"]


async def test_no_food_and_half_an_answer(photo: Path) -> None:
    for answer in ({"foods": []}, '{"foods": [{"name": "id'):
        with pytest.raises(Unreadable):
            await MealReader(ollama(answer), FoodTable()).read(photo)


async def test_ollama_off_is_not_the_photos_fault(photo: Path) -> None:
    with pytest.raises(ReaderUnavailable):
        await MealReader(ollama(500), FoodTable()).read(photo)


async def test_only_the_brain_stays_loaded() -> None:
    requests: list[dict] = []
    vision = ollama("", "", requests=requests)
    await vision.load()
    await vision.unload()
    assert [request["keep_alive"] for request in requests] == ["5m", 0]
    brain = JsonModel("http://nowhere", "brain", stays=True)
    await brain.unload()  # does nothing at all


def test_portions_in_words() -> None:
    assert [portion(1, "bowl"), portion(2, "piece"), portion(2, "glass"), portion(1.5, "cup")] == [
        "1 bowl",
        "2 pieces",
        "2 glasses",
        "1.5 cups",
    ]


@pytest.mark.parametrize(
    ("name", "row"),
    [
        ("Fresh Chapatis (2)", "Chapati"),
        ("Lentil soup (dal)", "Dal"),
        ("Sambhar", "Sambar"),
        ("masala dosas", "Masala dosa"),
        ("chocolate cake", "Cake"),
        ("Chickn curry", "Chicken curry"),
        ("Sweet chutney", "Sweet chutney"),
        ("Tomato chutney", "Tomato chutney"),
        ("Sliced tomatoes", "Salad"),
        ("Sushi", None),
    ],
)
def test_finding_a_food(name: str, row: str | None) -> None:
    found = FoodTable().find(name)
    assert (found.name if found else None) == row


def test_the_table_makes_sense() -> None:
    table = FoodTable()
    foods = set(table.rows.values())
    assert len(foods) >= 90
    assert all(0 <= food.kcal_min <= food.kcal_max <= 1000 for food in foods)
    sushi = [SeenFood(name="Sushi", quantity=2, portion="2 pieces")]
    assert table.calories(sushi) == UNKNOWN  # a wide range, but once: pieces can be tiny


# ---- photos ------------------------------------------------------------------


def test_photos_are_turned_and_made_smaller(tmp_path: Path) -> None:
    path = tmp_path / "sideways.jpg"
    exif = Image.Exif()
    exif[0x0112] = 6  # "turn me 90 degrees", as phones write it
    Image.new("RGB", (4000, 3000), "white").save(path, exif=exif)
    (tmp_path / "small.jpg").write_bytes(small_jpeg(path, 1000))
    with Image.open(tmp_path / "small.jpg") as image:
        assert image.size == (750, 1000)
    path.write_bytes(b"\xff\xd8\xff half a file")
    with pytest.raises(Unreadable):
        small_jpeg(path, 1000)

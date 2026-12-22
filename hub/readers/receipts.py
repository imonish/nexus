"""A receipt photo -> shop, amount, date and category (NX-1301).

OCR reads the text, and the brain finds the four fields in it. The brain is the small model that
is loaded anyway, so nothing extra goes into the GPU memory.

A 3B model sometimes makes up a number. So it must copy the total and the date as printed, and
we only believe what really stands in the text.
"""

import re
from datetime import date
from difflib import SequenceMatcher
from pathlib import Path
from typing import Literal, Protocol

from pydantic import BaseModel, Field

from hub.readers.model import JsonModel, Unreadable
from hub.readers.photos import small_jpeg
from mcp_servers.receipt import Receipt

LONGEST_SIDE = 1600
MAX_LINES = 90  # the shop is at the top and the total at the bottom; the middle can go
MAX_AMOUNT = 10_000_000
# The app's word is "Bills". The model never sees it: every receipt says "Bill No", and then it
# took a parking ticket for a bill.
UTILITIES = "Phone, power or rent"
Category = Literal[
    "Food & drinks", "Groceries", "Shopping", "Transport", "Health", "Phone, power or rent", "Other"
]

QUESTION = """This is the text of a receipt from India, line by line, as a scanner read it.
Find these fields:
- merchant: the name of the shop or restaurant, usually the first line. Not a person or address.
- total: the final amount the customer had to pay, copied exactly as printed. Not the subtotal,
  a tax, the cash given or the change.
- date: the date of the bill, copied exactly as printed.
- category: Food & drinks (restaurant, cafe, sweets, bakery), Groceries (supermarket, kirana,
  vegetables, milk), Transport (fuel, taxi, bus, train, parking), Health (pharmacy, doctor),
  Phone, power or rent (also internet and gas), Shopping (clothes, electronics, books, home),
  or Other.

The receipt:
"""


class Fields(BaseModel):
    merchant: str
    total: str
    date: str
    category: Category = Field(description="What kind of shop it is")


class TextReader(Protocol):
    name: str

    async def start(self) -> None: ...

    async def read(self, jpeg: bytes) -> list[str]: ...

    async def stop(self) -> None: ...


# "1,249.00", "₹ 349", "1249.5". Not part of a date or a time, and not a
# size (1L) or a tax rate (2.5%).
NUMBER = re.compile(
    r"(?<![\d.,/:-])(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{1,2})?(?![\dA-Za-z%/:-]|[.,]\d)"
)
TOTAL = re.compile(
    r"\b(grand\s*total|net\s*(amount|payable|total|amt)|amount\s*(payable|due)|bill\s*amount"
    r"|to\s*pay|total)\b",
    re.IGNORECASE,
)
NOT_THE_TOTAL = re.compile(r"sub\s*-?\s*total|total\s*(qty|items?|tax|gst|savings?)", re.IGNORECASE)
PAID = re.compile(r"\b(cash|change|tendered|received|balance)\b", re.IGNORECASE)
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
DAY_FIRST = re.compile(r"(?<!\d)(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})(?!\d)")
YEAR_FIRST = re.compile(r"(?<!\d)(\d{4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})(?!\d)")
MONTH_NAME = re.compile(
    r"(?<!\d)(\d{1,2})\s*[ /.-]?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*"
    r"\s*[ /.,'-]*\s*(\d{4}|\d{2})(?!\d)",
    re.IGNORECASE,
)


def amounts(text: str) -> list[float]:
    found = [float(match[1].replace(",", "") + (match[2] or "")) for match in NUMBER.finditer(text)]
    return [amount for amount in found if 0 < amount <= MAX_AMOUNT]


def dates(text: str) -> list[date]:
    """Every date in the text. India writes the day first: 05/12/2026 is 5 December."""
    found = []
    for match in DAY_FIRST.finditer(text):
        found.append((match.start(), match[3], match[2], match[1]))
    for match in YEAR_FIRST.finditer(text):
        found.append((match.start(), match[1], match[2], match[3]))
    for match in MONTH_NAME.finditer(text):
        found.append((match.start(), match[3], MONTHS.index(match[2].lower()) + 1, match[1]))
    result = []
    for _, year, month, day in sorted(found, key=lambda entry: entry[0]):
        full_year = int(year) + (2000 if int(year) < 100 else 0)
        try:
            result.append(date(full_year, int(month), int(day)))
        except ValueError:
            continue  # 32/13/2026: something else, or misread
    return result


def printed_totals(lines: list[str]) -> list[float]:
    """The amounts on the lines that say "total" or "amount payable", from top to bottom."""
    found = []
    for line, following in zip(lines, [*lines[1:], ""], strict=True):
        if TOTAL.search(line) and not NOT_THE_TOTAL.search(line):
            # Some printers put the amount on the next line.
            numbers = amounts(line) or amounts(following)
            found += numbers[-1:]
    return found


def pick_total(claimed: str, lines: list[str]) -> float | None:
    """What the receipt itself calls the total. The model only chooses between several of those,
    or helps when there is none: on its own it often takes the cash or the change."""
    said = amounts(claimed)[-1:]
    totals = printed_totals(lines)
    if totals:
        return said[0] if said and said[0] in totals else totals[-1]
    printed = {amount for line in lines if not PAID.search(line) for amount in amounts(line)}
    return said[0] if said and said[0] in printed else None


def pick_date(claimed: str, text: str, photo_taken: date) -> date:
    """A receipt is from the day of the photo or before. No date on it: the day of the photo."""
    printed = [day for day in dates(text) if day <= photo_taken]
    said = [day for day in dates(claimed) if day in printed]
    return (said or printed or [photo_taken])[0]


def pick_merchant(claimed: str, lines: list[str]) -> str:
    """The model's name, if something like it is on the receipt; otherwise the first line."""
    name = " ".join(claimed.split()).strip(" .,:*-")
    text = " ".join(lines).lower()
    match = SequenceMatcher(None, name.lower(), text, autojunk=False).find_longest_match()
    if len(name) < 2 or match.size < 0.5 * len(name):
        name = next((line for line in lines if sum(map(str.isalpha, line)) > 2), "Unknown shop")
    name = name[:120].strip()
    return name.title() if name.isupper() else name


class ReceiptReader:
    def __init__(self, ocr: TextReader, brain: JsonModel) -> None:
        self.ocr, self.brain = ocr, brain
        self.model = f"{ocr.name} + {brain.model}"

    async def load(self) -> None:
        await self.ocr.start()

    async def unload(self) -> None:
        await self.ocr.stop()

    async def read(self, photo: Path, photo_taken: date) -> Receipt:
        lines = await self.ocr.read(small_jpeg(photo, LONGEST_SIDE))
        return await self.understand(lines, photo_taken)

    async def understand(self, lines: list[str], photo_taken: date) -> Receipt:
        if len(lines) > MAX_LINES:
            lines = lines[: MAX_LINES // 3] + lines[-2 * MAX_LINES // 3 :]
        text = "\n".join(line[:160] for line in lines)
        fields = await self.brain.ask(QUESTION + text, Fields)
        amount = pick_total(fields.total, lines)
        if amount is None:
            raise Unreadable("There is no total on this receipt")
        return Receipt(
            merchant=pick_merchant(fields.merchant, lines),
            amount=amount,
            date=pick_date(fields.date, text, photo_taken),
            category="Bills" if fields.category == UTILITIES else fields.category,
        )

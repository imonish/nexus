"""What the basket's routes take and give back (Day 11). The app's types.ts says the same."""

import json
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from hub.database import BasketRecord, as_utc
from hub.schemas import RequestBody

MAX_NOTE = 4000  # characters in one note: two minutes of speech fit easily

NoteText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_NOTE)
]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class Food(RequestBody):
    name: ShortText
    portion: ShortText


class MealResult(RequestBody):
    items: list[Food] = Field(max_length=30)
    kcal_min: int = Field(ge=0, le=20_000)
    kcal_max: int = Field(ge=0, le=20_000)


class ReceiptResult(RequestBody):
    amount: float = Field(ge=0, le=10_000_000)
    currency: Literal["INR"] = "INR"
    merchant: ShortText
    date: date
    category: ShortText


class BasketItem(BaseModel):
    id: str
    kind: Literal["meal", "receipt", "note"]
    status: Literal["pending", "processed", "failed"]
    created_at: datetime
    text: str | None = None
    image_url: str | None = Field(default=None, examples=["/basket/0f3a/photo"])
    result: MealResult | ReceiptResult | None = None

    @classmethod
    def from_record(cls, record: BasketRecord) -> "BasketItem":
        return cls(
            id=record.id,
            kind=record.kind,
            status=record.status,
            created_at=as_utc(record.created_at),
            text=record.text,
            image_url=f"/basket/{record.id}/photo" if record.photo else None,
            result=json.loads(record.result_json) if record.result_json else None,
        )


class NoteRequest(RequestBody):
    text: NoteText = Field(examples=["Service the bike on Friday"])


class BasketPatch(RequestBody):
    """A note's new text, or what the hub misread in a photo."""

    text: NoteText | None = None
    result: MealResult | ReceiptResult | None = None


class NoteHit(BaseModel):
    item: BasketItem
    score: float = Field(description="How close in meaning, 0 to 1")


class LiveBasket(BaseModel):
    """Something was added to the basket, corrected, or read by a model."""

    type: Literal["basket"] = "basket"
    item: BasketItem


class LiveBasketGone(BaseModel):
    """The owner deleted an item: the open apps take it off the screen."""

    type: Literal["basket_gone"] = "basket_gone"
    id: str

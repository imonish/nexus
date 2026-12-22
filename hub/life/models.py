"""What the routes for daily life take and give back. The app's types.ts says the same."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, field_validator

from hub.schemas import RequestBody

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
ClockTime = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
Answer = Literal["yes", "no"]
Place = Literal["home", "college"]


class RoutineInput(RequestBody):
    title: Title = Field(examples=["Gym"])
    time: ClockTime = Field(examples=["18:30"])
    days: list[Annotated[int, Field(ge=0, le=6)]] = Field(
        min_length=1, max_length=7, description="0 = Sunday to 6 = Saturday"
    )
    ask_checkin: bool = True

    @field_validator("days")
    @classmethod
    def once_each(cls, days: list[int]) -> list[int]:
        return sorted(set(days))


class Routine(RoutineInput):
    id: str


class CheckIn(BaseModel):
    """Did you do it? `id` is the routine's id and the date, so asking twice is the same one."""

    id: str = Field(examples=["0f3a_2026-12-23"])
    routine_id: str
    date: date
    answer: Answer | None = None
    answered_at: datetime | None = None


class CheckInAnswer(RequestBody):
    answer: Answer


class SleepInput(RequestBody):
    hours: float = Field(ge=0, le=24, multiple_of=0.25, examples=[7.5])


class PlaceEventInput(RequestBody):
    """The phone noticed this itself. It never says where home or college is."""

    place: Place
    event: Literal["left", "reached"]
    at: AwareDatetime


class PlaceEvent(BaseModel):
    place: Place
    event: Literal["left", "reached"]
    at: datetime


class LiveLife(BaseModel):
    """Something on the Life screen changed: the app asks for it again."""

    type: Literal["life"] = "life"

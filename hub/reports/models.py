"""The reports, as the app shows them. The app's types.ts says the same."""

from datetime import date

from pydantic import BaseModel, Field


class DailyReport(BaseModel):
    date: date
    summary: str
    kcal_min: int = 0
    kcal_max: int = 0
    spent: float = Field(default=0, description="In rupees, from receipts with this date")
    sleep_hours: float | None = Field(default=None, description="The night before this day")
    checkins_done: int = 0
    checkins_total: int = 0


class Habit(BaseModel):
    """One routine over the week, e.g. Gym 3 of 4."""

    title: str
    done: int
    total: int


class WeeklyReport(BaseModel):
    week_start: date
    summary: str
    days: list[DailyReport] = Field(description="Only days that have begun")
    habits: list[Habit]

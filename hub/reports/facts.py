"""Count a day and a week from the basket, the check-ins and the sleep. No model is involved."""

import json
from collections import Counter
from datetime import date, datetime, timedelta
from typing import NamedTuple

from hub.basket.store import BasketStore
from hub.database import as_utc
from hub.life import LifeStore
from hub.reports.models import DailyReport, Habit


def local_midnight(day: date) -> datetime:
    """The hub's laptop and the phone are in the same place, so its calendar is the right one."""
    return datetime.combine(day, datetime.min.time()).astimezone()


def rupees(amount: float) -> str:
    """1234567.5 -> "₹12,34,567.50": India puts the commas in twos after the first three."""
    whole, cents = f"{amount:.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    while head:
        head, tail = head[:-2], f"{head[-2:]},{tail}"
    return f"₹{tail}" if cents == "00" else f"₹{tail}.{cents}"


def count_days(
    basket: BasketStore, life: LifeStore, first: date, last: date
) -> tuple[list[DailyReport], list[Habit]]:
    """One report without words for every day from `first` to `last`, and the routines' scores."""
    days = {
        first + timedelta(days=n): DailyReport(date=first + timedelta(days=n), summary="")
        for n in range((last - first).days + 1)
    }
    # A receipt counts for the day printed on it, and nobody photographs it before that day.
    for record in basket.read_photos(local_midnight(first)):
        result = json.loads(record.result_json or "{}")
        if record.kind == "receipt":
            day = days.get(date.fromisoformat(result["date"]))
            if day:
                day.spent = round(day.spent + result["amount"], 2)
        else:
            day = days.get(as_utc(record.created_at).astimezone().date())
            if day:
                day.kcal_min += result["kcal_min"]
                day.kcal_max += result["kcal_max"]
    for day, hours in life.sleep(first, last).items():
        days[day].sleep_hours = hours

    titles = {routine.id: routine.title for routine in life.routines()}
    done: Counter[str] = Counter()
    asked: Counter[str] = Counter()
    # What the routines ask now, and the answers of routines that were deleted since.
    for day in days:
        for checkin in life.checkins(day):
            count(days[day], titles[checkin.routine_id], checkin.answer, done, asked)
    for answer in life.answers(first, last):
        if answer.routine_id not in titles:
            count(days[answer.day], answer.title, answer.answer, done, asked)
    habits = [Habit(title=title, done=done[title], total=total) for title, total in asked.items()]
    return list(days.values()), sorted(habits, key=lambda habit: habit.title.lower())


def count(
    day: DailyReport, title: str, answer: str | None, done: Counter[str], asked: Counter[str]
) -> None:
    day.checkins_total += 1
    asked[title] += 1
    if answer == "yes":
        day.checkins_done += 1
        done[title] += 1


class Fact(NamedTuple):
    """`number` is what must stay word for word: Fact("Did", "3 of 5", "check-ins")."""

    what: str
    number: str
    rest: str = ""

    def __str__(self) -> str:
        return " ".join(filter(None, self))


def day_facts(day: DailyReport) -> list[Fact]:
    facts = []
    if day.sleep_hours is not None:
        facts.append(Fact("Slept", f"{day.sleep_hours:g} hours"))
    if day.kcal_max:
        facts.append(Fact("Ate about", f"{day.kcal_min:,}-{day.kcal_max:,} kcal"))
    if day.spent:
        facts.append(Fact("Spent", rupees(day.spent)))
    if day.checkins_total:
        facts.append(Fact("Did", f"{day.checkins_done} of {day.checkins_total}", "check-ins"))
    return facts


def week_facts(days: list[DailyReport], habits: list[Habit]) -> list[Fact]:
    """Averages only over days with data: a day without meal photos was not a day without food."""
    facts = []
    nights = [day.sleep_hours for day in days if day.sleep_hours is not None]
    if nights:
        facts.append(Fact("Slept on average", f"{sum(nights) / len(nights):.1f} hours", "a night"))
    eaten = [day for day in days if day.kcal_max]
    if eaten:
        low = round(sum(day.kcal_min for day in eaten) / len(eaten), -1)
        high = round(sum(day.kcal_max for day in eaten) / len(eaten), -1)
        facts.append(Fact("Ate about", f"{low:,.0f}-{high:,.0f} kcal", "a day"))
    spent = sum(day.spent for day in days)
    if spent:
        facts.append(Fact("Spent", rupees(spent)))
    # The gym by name: it is what the owner asks first. Then the routine that went best.
    gym = [habit for habit in habits if "gym" in habit.title.lower()]
    others = sorted((h for h in habits if h not in gym), key=lambda h: -h.done / h.total)
    facts += [Fact(f"{h.title}:", f"{h.done} of {h.total}", "times") for h in (gym + others)[:2]]
    done, total = sum(d.checkins_done for d in days), sum(d.checkins_total for d in days)
    if total:
        facts.append(Fact("Did", f"{done} of {total}", "check-ins"))
    return facts


def plain_sentence(facts: list[Fact], nothing: str) -> str:
    """The hub's own words: not pretty, always right."""
    if not facts:
        return nothing
    parts = [str(facts[0])]
    for fact in facts[1:]:
        # "Slept", then "ate about", but a routine keeps its own name: "Gym: 3 of 4 times".
        text = str(fact)
        parts.append(text if fact.what.endswith(":") else text[0].lower() + text[1:])
    joined = parts[0] if len(parts) == 1 else f"{', '.join(parts[:-1])} and {parts[-1]}"
    return f"{joined}."

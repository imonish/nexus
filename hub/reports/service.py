"""Make a report: count, ask the brain for the words once, and remember them."""

import asyncio
import hashlib
from collections.abc import Callable
from datetime import date, timedelta

from sqlalchemy import Engine
from sqlmodel import Session

from hub.basket.store import BasketStore
from hub.database import SummaryRecord
from hub.life import LifeStore
from hub.reports.facts import Fact, count_days, day_facts, plain_sentence, week_facts
from hub.reports.models import DailyReport, WeeklyReport
from hub.reports.words import Writer


def fingerprint(facts: list[Fact]) -> str:
    return hashlib.sha256(repr(facts).encode()).hexdigest()[:16]


class Reports:
    def __init__(
        self,
        engine: Engine,
        basket: BasketStore,
        life: LifeStore,
        writer: Writer,
        brain_is_out: Callable[[], bool] = lambda: False,
    ) -> None:
        self.engine, self.basket, self.life, self.writer = engine, basket, life, writer
        # During the nightly batch the brain must stay out of the GPU memory.
        self.brain_is_out = brain_is_out

    def _remembered(self, key: str, facts: str) -> str | None:
        with Session(self.engine) as session:
            record = session.get(SummaryRecord, key)
            return record.text if record and record.facts == facts else None

    def _remember(self, key: str, facts: str, text: str) -> None:
        with Session(self.engine) as session:
            session.merge(SummaryRecord(key=key, facts=facts, text=text))
            session.commit()

    async def _words(self, key: str, period: str, facts: list[Fact], nothing: str) -> str:
        """The brain writes a summary once for the same facts; opening the app again is free."""
        plain = plain_sentence(facts, nothing)
        if len(facts) < 2:
            return plain  # one fact is a sentence already
        known = fingerprint(facts)
        text = await asyncio.to_thread(self._remembered, key, known)
        if text is None:
            if self.brain_is_out():
                return plain
            lines = [f"{what} {phrase}" for what, phrase in facts]
            text = await self.writer.write(period, lines, [phrase for _, phrase in facts])
            if text is None:
                return plain
            await asyncio.to_thread(self._remember, key, known, text)
        return text

    async def daily(self, day: date, today: date) -> DailyReport:
        [report], _ = await asyncio.to_thread(count_days, self.basket, self.life, day, day)
        period = "today, which is not over yet" if day == today else "that day"
        nothing = "Nothing logged yet today." if day == today else "Nothing was logged that day."
        report.summary = await self._words(f"day {day}", period, day_facts(report), nothing)
        return report

    async def weekly(self, start: date, today: date) -> WeeklyReport | None:
        """None if nothing at all was logged in that week, or it has not begun."""
        last = min(start + timedelta(days=6), today)
        if last < start:
            return None
        days, habits = await asyncio.to_thread(count_days, self.basket, self.life, start, last)
        facts = week_facts(days, habits)
        if not any(day_facts(day) for day in days):
            return None
        for day in days:
            day.summary = plain_sentence(day_facts(day), "Nothing was logged that day.")
        period = "this week so far" if last == today else "that week"
        summary = await self._words(f"week {start}", period, facts, "Nothing was logged.")
        return WeeklyReport(week_start=start, summary=summary, days=days, habits=habits)

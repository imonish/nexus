"""Routines, check-ins and place events in SQLite. Blocking, like hub/devices/store.py.

A check-in is stored only when it is answered. Which ones there are on a day follows from the
routines, so nothing has to create them at midnight.
"""

import uuid
from datetime import date, datetime, timedelta
from typing import Literal

from sqlalchemy import Engine
from sqlmodel import Session, col, delete, select

from hub.database import (
    CheckInRecord,
    PlaceEventRecord,
    RoutineRecord,
    SleepRecord,
    as_utc,
    utc_now,
)
from hub.life.models import CheckIn, PlaceEvent, PlaceEventInput, Routine, RoutineInput

KEEP_PLACES = timedelta(days=90)


def sunday_first(day: date) -> int:
    """0 = Sunday, like the app and JavaScript; Python says 0 = Monday."""
    return (day.weekday() + 1) % 7


def to_routine(record: RoutineRecord) -> Routine:
    return Routine(
        id=record.id,
        title=record.title,
        time=record.time,
        days=[int(day) for day in record.days],
        ask_checkin=record.ask_checkin,
    )


def checkin_id(routine_id: str, day: date) -> str:
    return f"{routine_id}_{day.isoformat()}"


class LifeStore:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def _session(self) -> Session:
        return Session(self.engine, expire_on_commit=False)

    # ---- routines ------------------------------------------------------------

    def routines(self) -> list[Routine]:
        with self._session() as session:
            query = select(RoutineRecord).order_by(RoutineRecord.time, RoutineRecord.title)
            return [to_routine(record) for record in session.exec(query)]

    def save_routine(self, routine: RoutineInput, routine_id: str | None = None) -> Routine | None:
        """Add a routine, or change the one with this id. None if there is no such routine."""
        with self._session() as session:
            if routine_id is None:
                record = RoutineRecord(id=uuid.uuid4().hex, created_at=utc_now(), title="", time="")
            elif (found := session.get(RoutineRecord, routine_id)) is not None:
                record = found
            else:
                return None
            record.title, record.time = routine.title, routine.time
            record.days = "".join(map(str, routine.days))
            record.ask_checkin = routine.ask_checkin
            session.add(record)
            session.commit()
            return to_routine(record)

    def delete_routine(self, routine_id: str) -> bool:
        """The answers stay, with the routine's name, so last week's report does not change."""
        with self._session() as session:
            record = session.get(RoutineRecord, routine_id)
            if record is None:
                return False
            session.delete(record)
            session.commit()
            return True

    # ---- check-ins -----------------------------------------------------------

    def checkins(self, day: date) -> list[CheckIn]:
        """The check-ins of one day, by time: answered or not."""
        with self._session() as session:
            routines = session.exec(
                select(RoutineRecord).order_by(RoutineRecord.time, RoutineRecord.title)
            ).all()
            answers = {
                answer.routine_id: answer
                for answer in session.exec(select(CheckInRecord).where(CheckInRecord.day == day))
            }
        found = []
        for routine in routines:
            answer = answers.get(routine.id)
            if answer is None and not asked_on(routine, day):
                continue
            found.append(
                CheckIn(
                    id=checkin_id(routine.id, day),
                    routine_id=routine.id,
                    date=day,
                    answer=answer.answer if answer else None,
                    answered_at=as_utc(answer.answered_at) if answer else None,
                )
            )
        return found

    def answer(self, routine_id: str, day: date, answer: Literal["yes", "no"]) -> CheckIn | None:
        """Save or change an answer. None if that routine asks nothing on that day."""
        with self._session() as session:
            routine = session.get(RoutineRecord, routine_id)
            if routine is None:
                return None
            record = session.get(CheckInRecord, (routine_id, day))
            if record is None:
                if not asked_on(routine, day):
                    return None
                record = CheckInRecord(routine_id=routine_id, day=day, title=routine.title)
            record.answer, record.answered_at = answer, utc_now()
            session.add(record)
            session.commit()
            return CheckIn(
                id=checkin_id(routine_id, day),
                routine_id=routine_id,
                date=day,
                answer=answer,
                answered_at=as_utc(record.answered_at),
            )

    def answers(self, first: date, last: date) -> list[CheckInRecord]:
        """Every answer from `first` to `last`, also those of deleted routines: for reports."""
        with self._session() as session:
            query = select(CheckInRecord).where(
                CheckInRecord.day >= first, CheckInRecord.day <= last
            )
            return list(session.exec(query))

    # ---- sleep ---------------------------------------------------------------

    def set_sleep(self, day: date, hours: float) -> None:
        with self._session() as session:
            session.merge(SleepRecord(day=day, hours=hours))
            session.commit()

    def sleep(self, first: date, last: date) -> dict[date, float]:
        """Hours by day, only for the days that have any."""
        with self._session() as session:
            query = select(SleepRecord).where(SleepRecord.day >= first, SleepRecord.day <= last)
            return {record.day: record.hours for record in session.exec(query)}

    # ---- places --------------------------------------------------------------

    def add_place_event(self, event: PlaceEventInput, by: str) -> None:
        """Once per moment: the phone sends an event again when it is not sure it arrived."""
        with self._session() as session:
            session.merge(
                PlaceEventRecord(
                    at=as_utc(event.at), device_id=by, place=event.place, event=event.event
                )
            )
            too_old = utc_now() - KEEP_PLACES
            session.exec(delete(PlaceEventRecord).where(col(PlaceEventRecord.at) < too_old))
            session.commit()

    def place_events(self, start: datetime, end: datetime) -> list[PlaceEvent]:
        with self._session() as session:
            query = (
                select(PlaceEventRecord)
                .where(PlaceEventRecord.at >= start, PlaceEventRecord.at < end)
                .order_by(PlaceEventRecord.at)
            )
            return [
                PlaceEvent(place=record.place, event=record.event, at=as_utc(record.at))
                for record in session.exec(query)
            ]


def asked_on(routine: RoutineRecord, day: date) -> bool:
    """Does the routine ask on that day? Not before it was made, in this laptop's time zone."""
    made = as_utc(routine.created_at).astimezone().date()
    return routine.ask_checkin and str(sunday_first(day)) in routine.days and day >= made

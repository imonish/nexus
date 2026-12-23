"""Routines by voice: when a question is about them, and their way into the hub's database.

The model only finds the name of a new routine. The time and the days come from the owner's own
words (hub/brain/when.py), and without a time nothing is added.
"""

import asyncio
import re
from collections.abc import Iterable
from datetime import datetime
from typing import Any

from starlette.datastructures import State

from hub.auth import Caller
from hub.brain.when import said_days, said_time
from hub.life.models import LiveLife, RoutineInput
from hub.life.store import sunday_first
from mcp_servers.routine import RoutineLine

ROUTINES = re.compile(
    r"\b(?:routines?|habits?|check-?ins?|remind me(?! what)|every ?day|daily|week ?days?|"
    r"every (?:single )?(?:morning|afternoon|evening|night|sunday|monday|tuesday|wednesday|"
    r"thursday|friday|saturday|week ?end))\b",
    re.IGNORECASE,
)
POLITE = (
    r"^\s*(?:hey nexus,?\s+)?(?:please |can you |could you |will you |i want to |i want you to )*"
)
NEW = re.compile(
    POLITE + r"(?:add|create|make|set(?: up)?|schedule|start|remind me|new routine)\b"
    r"|^(?!\s*(?:what|when|which|who|did|do|does|is|are|was|have|has)\b).*\bremind me\b",
    re.IGNORECASE,
)
CHANGE = re.compile(
    POLITE + r"(?:delete|remove|cancel|change|move|edit|rename|stop|clear)\b"
    r".*\b(?:routines?|habits?|check-?ins?|remind\w*)\b",
    re.IGNORECASE,
)
# "Remind me to call mom at 7 PM" is once, and a routine repeats.
REPEATS = re.compile(r"\broutine\b", re.IGNORECASE)

SMALL_WORDS = frozenset("a an and at for in my of on the to".split())

IN_THE_APP = "You can change or delete a routine in the app, on the Life tab."
NO_TIME = (
    "At what time? Say it in one sentence, for example: "
    "add a routine to drink water every day at 8 AM."
)
ONLY_ONCE = (
    "I cannot remind you just once yet, only of things that repeat. Say on which days, for "
    "example: remind me to drink water every day at 8 AM."
)


def named_routine(question: str, titles: Iterable[str]) -> str:
    """The routine that the question names, or "". The longest wins: "Gym" and "Gym bag"."""
    said = question.lower()
    named = [t for t in titles if re.search(rf"\b{re.escape(t.lower())}\b", said)]
    return max(named, key=len, default="")


def routine_tools(question: str, titles: Iterable[str]) -> set[str]:
    """Which routine tools fit, if any. "Did I go to the gym?" counts when "Gym" is a routine."""
    if ROUTINES.search(question):
        return {"add_routine"} if NEW.search(question) else {"list_routines"}
    return {"list_routines"} if named_routine(question, titles) else set()


def is_own_title(question: str, title: str) -> bool:
    """Most of the title's words must be the owner's: "Drink coffee" is not "drink water"."""
    said = question.lower()
    words = [w for w in re.findall(r"\w+", title.lower()) if w not in SMALL_WORDS]
    known = [w for w in words if re.search(rf"\b{re.escape(w)}", said)]
    return len(known) * 2 > len(words)


def what_was_said(tool: str, title: object, question: str, titles: Iterable[str]) -> dict[str, Any]:
    """The arguments of a routine tool: everything but the title comes from the owner's words."""
    if tool == "list_routines":
        return {"routine": named_routine(question, titles)}
    days = said_days(question) or list(range(7))
    return {"title": title, "time": said_time(question), "days": days}


def cannot_do(question: str) -> str:
    """What to answer without the model, or ""."""
    if CHANGE.search(question):
        return IN_THE_APP
    if not (ROUTINES.search(question) and NEW.search(question)):
        return ""
    if said_time(question) is None:
        return NO_TIME
    return "" if said_days(question) or REPEATS.search(question) else ONLY_ONCE


class HubRoutines:
    """Implements RoutineBackend."""

    def __init__(self, state: State, caller: Caller) -> None:
        self._state = state
        self._caller = caller

    async def add(self, title: str, time: str, days: list[int]) -> None:
        state = self._state
        routine = RoutineInput(title=title, time=time, days=days)
        await asyncio.to_thread(state.life.save_routine, routine)
        state.feed.publish(LiveLife())
        await asyncio.to_thread(
            state.store.log, self._caller.name, "life.changed", detail="Added a routine"
        )

    async def routines(self) -> list[RoutineLine]:
        life, today = self._state.life, datetime.now().astimezone().date()
        found = await asyncio.to_thread(life.routines)
        checkins = await asyncio.to_thread(life.checkins, today)
        answers = {checkin.routine_id: checkin.answer or "open" for checkin in checkins}
        return [
            RoutineLine(title=r.title, time=r.time, days=r.days, today=answers.get(r.id))
            for r in found
        ]

    async def today(self) -> int:
        return sunday_first(datetime.now().astimezone().date())

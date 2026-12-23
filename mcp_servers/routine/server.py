"""The routine MCP server: two tools over the owner's daily routines.

- add_routine    something that repeats, with a time and days; the phone then reminds;
- list_routines  what is planned, and what was done today.

Changing and deleting stay in the app, where the owner sees what they touch. Like the other
servers it only knows a backend, which the hub gives it for one signed-in caller
(hub/brain/routines.py).
"""

from typing import Annotated, Literal, Protocol

from mcp.server import MCPServer
from pydantic import BaseModel, Field

DAY_NAMES = ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
GROUPS = {
    (0, 1, 2, 3, 4, 5, 6): "every day",
    (1, 2, 3, 4, 5): "on weekdays",
    (0, 6): "at the weekend",
}
CLOCK = r"^([01]\d|2[0-3]):[0-5]\d$"
Day = Annotated[int, Field(ge=0, le=6)]


class RoutineLine(BaseModel):
    title: str
    time: str = Field(pattern=CLOCK)
    days: list[Day]
    # Today's check-in: "open" is not answered yet, None is not asked today.
    today: Literal["yes", "no", "open"] | None = None


class RoutineBackend(Protocol):
    async def add(self, title: str, time: str, days: list[int]) -> None: ...

    async def routines(self) -> list[RoutineLine]:
        """All of them, by time of day."""
        ...

    async def today(self) -> int:
        """0 = Sunday to 6 = Saturday."""
        ...


def clock_words(time: str) -> str:
    """ "18:30" -> "6:30 PM", which also sounds right when it is spoken."""
    hour, minute = int(time[:2]), time[3:]
    return f"{hour % 12 or 12}:{minute} {'AM' if hour < 12 else 'PM'}"


def day_words(days: list[int]) -> str:
    days = sorted(set(days))
    if group := GROUPS.get(tuple(days)):
        return group
    names = [DAY_NAMES[day] for day in days]
    return "on " + (
        " and ".join([", ".join(names[:-1]), names[-1]]) if len(names) > 1 else names[0]
    )


def build_routine_server(backend: RoutineBackend) -> MCPServer:
    server = MCPServer("nexus-routine", log_level=None)

    @server.tool()
    async def add_routine(
        title: Annotated[
            str, Field(description="What to do, in 1 to 5 words", min_length=1, max_length=60)
        ],
        time: Annotated[str, Field(description="24-hour time, like 18:30", pattern=CLOCK)],
        days: Annotated[
            list[Day], Field(description="0 is Sunday, 6 is Saturday", min_length=1, max_length=7)
        ],
    ) -> str:
        """Add a routine: something the user wants to do again and again at a fixed time."""
        await backend.add(title, time, days)
        return f"Added your routine {title}, {day_words(days)} at {clock_words(time)}"

    @server.tool()
    async def list_routines(
        routine: Annotated[str, Field(description="Only this routine; empty for all")] = "",
    ) -> str:
        """The user's routines: when they are, and whether today's are done."""
        weekday = await backend.today()
        lines = await backend.routines()
        if routine:
            lines = [line for line in lines if line.title.lower() == routine.lower()] or lines
        if not lines:
            return "You have no routines yet. Say, for example: add a routine, gym daily at 6 PM."
        answers = {"yes": "done", "no": "not done", "open": "not answered yet", None: ""}
        today, others = [], []
        for line in lines:
            if weekday in line.days or line.today:
                state = f", {answers[line.today]}" if line.today else ""
                today.append(f"{line.title} at {clock_words(line.time)}{state}")
            else:
                others.append(f"{line.title} {day_words(line.days)} at {clock_words(line.time)}")
        said = f"Today: {'; '.join(today)}." if today else "Nothing is planned for today."
        return f"{said} Other days: {'; '.join(others)}." if others else said

    return server

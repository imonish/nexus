"""REST endpoints for routines, check-ins and places (NX-1201 to NX-1204).

Like the basket, only the owner and their apps may use them.
"""

import asyncio
from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response, status

from hub.devices.api import errors
from hub.life.models import (
    CheckIn,
    CheckInAnswer,
    LiveLife,
    PlaceEvent,
    PlaceEventInput,
    Routine,
    RoutineInput,
    SleepInput,
)
from hub.security.auth import Caller, require_controller

router = APIRouter(tags=["life"])

Controller = Annotated[Caller, Depends(require_controller)]
RoutineId = Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")]
Moment = Annotated[datetime, Query(description="With its time zone")]


async def changed(request: Request, caller: Caller, did: str) -> None:
    """The other apps look again. The log does not name the routine: it can be private."""
    state = request.app.state
    state.feed.publish(LiveLife())
    await asyncio.to_thread(state.store.log, caller.name, "life.changed", detail=did)


def no_such_routine() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "That routine no longer exists")


@router.get("/routines", response_model=list[Routine], responses=errors(401, 403))
def list_routines(request: Request, _caller: Controller) -> list[Routine]:
    """Every routine, by time of day."""
    return request.app.state.life.routines()


@router.post(
    "/routines",
    status_code=status.HTTP_201_CREATED,
    response_model=Routine,
    responses=errors(401, 403, 429),
)
async def add_routine(body: RoutineInput, request: Request, caller: Controller) -> Routine:
    routine = await asyncio.to_thread(request.app.state.life.save_routine, body)
    await changed(request, caller, "Added a routine")
    return routine


@router.put("/routines/{routine_id}", response_model=Routine, responses=errors(401, 403, 404, 429))
async def change_routine(
    routine_id: RoutineId, body: RoutineInput, request: Request, caller: Controller
) -> Routine:
    routine = await asyncio.to_thread(request.app.state.life.save_routine, body, routine_id)
    if routine is None:
        raise no_such_routine()
    await changed(request, caller, "Changed a routine")
    return routine


@router.delete(
    "/routines/{routine_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=errors(401, 403, 404, 429),
)
async def delete_routine(routine_id: RoutineId, request: Request, caller: Controller) -> Response:
    """Its answers stay for the reports."""
    if not await asyncio.to_thread(request.app.state.life.delete_routine, routine_id):
        raise no_such_routine()
    await changed(request, caller, "Deleted a routine")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/checkins", response_model=list[CheckIn], responses=errors(401, 403))
def list_checkins(
    request: Request,
    _caller: Controller,
    day: Annotated[date, Query(alias="date", description="The phone's own date")],
) -> list[CheckIn]:
    """What the routines ask on that day, answered or not."""
    return request.app.state.life.checkins(day)


@router.post(
    "/checkins/{routine_id}_{day}", response_model=CheckIn, responses=errors(401, 403, 404, 429)
)
async def answer_checkin(
    routine_id: RoutineId, day: date, body: CheckInAnswer, request: Request, caller: Controller
) -> CheckIn:
    """Yes, I did it, or no. Can be changed later."""
    checkin = await asyncio.to_thread(request.app.state.life.answer, routine_id, day, body.answer)
    if checkin is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "There is no such check-in on that day")
    await changed(request, caller, "Answered a check-in")
    return checkin


@router.put(
    "/sleep/{day}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=errors(401, 403, 429),
)
async def set_sleep(day: date, body: SleepInput, request: Request, caller: Controller) -> Response:
    """How long you slept in the night before this day (for NX-1402). Can be changed later."""
    await asyncio.to_thread(request.app.state.life.set_sleep, day, body.hours)
    await changed(request, caller, "Saved the hours of sleep")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/places/events",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=errors(401, 403, 429),
)
async def add_place_event(body: PlaceEventInput, request: Request, caller: Controller) -> Response:
    """The phone left or reached home or college (NX-1204)."""
    state = request.app.state
    await asyncio.to_thread(state.life.add_place_event, body, caller.name)
    state.feed.publish(LiveLife())
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/places/events", response_model=list[PlaceEvent], responses=errors(401, 403))
def list_place_events(
    request: Request, _caller: Controller, start: Moment, end: Moment
) -> list[PlaceEvent]:
    """When the owner left or reached a place, oldest first. Deleted after 90 days."""
    if start.tzinfo is None or end.tzinfo is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "start and end need a time zone")
    return request.app.state.life.place_events(start.astimezone(UTC), end.astimezone(UTC))

"""REST endpoints of the nightly batch: start it now, and see what the last runs did."""

import asyncio
import logging
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status

from hub.devices.api import errors
from hub.nightly.batch import BatchBusy
from hub.nightly.models import BatchRun, BatchStart
from hub.security.auth import Caller, require_controller

logger = logging.getLogger("nexus.hub.nightly")
router = APIRouter(prefix="/basket", tags=["basket"])

Controller = Annotated[Caller, Depends(require_controller)]


def busy() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "The hub is reading your photos already")


@router.post(
    "/process",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=BatchStart,
    responses=errors(401, 403, 409, 429),
)
async def process_now(request: Request, caller: Controller, later: BackgroundTasks) -> BatchStart:
    """Read the waiting photos now instead of tonight. The results arrive on `/ws/live`.

    With meal photos the assistant is slow for a minute: the vision model needs its place.
    """
    state = request.app.state
    if state.batch.is_running:
        raise busy()
    waiting = await asyncio.to_thread(state.batch.waiting)
    if waiting:

        async def run() -> None:
            try:
                await state.batch.run("asked")
            except BatchBusy:
                logger.info("Two apps asked for the batch at the same moment; one run is enough")

        later.add_task(run)
        await asyncio.to_thread(
            state.store.log, caller.name, "basket.changed", detail="Asked to read the photos now"
        )
    return BatchStart(waiting=len(waiting))


@router.get("/runs", response_model=list[BatchRun], responses=errors(401, 403))
def list_runs(
    request: Request,
    _caller: Controller,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> list[BatchRun]:
    """The last runs: which models, how long they took to load, and the peak GPU memory."""
    return request.app.state.batch.runs.latest(limit)

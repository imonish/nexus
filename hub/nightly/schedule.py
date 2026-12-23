"""When the batch runs: every night at NIGHTLY_AT, on this laptop's clock.

A laptop sleeps at night too. So we do not ask "is it 02:00?" but "is a photo from before the
last 02:00 still waiting?". If it is, the batch runs as soon as the laptop is awake again.
"""

import asyncio
import logging
from collections.abc import Callable
from datetime import datetime, time, timedelta

from hub.nightly.batch import Batch, BatchBusy

logger = logging.getLogger("nexus.hub.nightly")

LOOK_EVERY = 60.0  # seconds
AFTER_A_PROBLEM = timedelta(hours=1)


def last_due(now: datetime, at: time) -> datetime:
    """The latest moment, now or before, when the clock showed `at`. `now` has a time zone."""
    due = datetime.combine(now.date(), at).astimezone()
    if due > now:
        due = datetime.combine(now.date() - timedelta(days=1), at).astimezone()
    return due


async def look(batch: Batch, now: datetime, at: time) -> bool:
    """Run the batch if it is due. False: something did not work, so do not try again at once."""
    if not await asyncio.to_thread(batch.waiting, last_due(now, at)):
        return True
    try:
        run = await batch.run("night")
    except BatchBusy:
        return True
    return run is None or all(step.problem is None for step in run.steps)


async def keep_schedule(
    batch: Batch,
    at: time,
    clock: Callable[[], datetime] = lambda: datetime.now().astimezone(),
    every: float = LOOK_EVERY,
) -> None:
    """Runs as long as the hub does."""
    not_before = clock()
    while True:
        if clock() >= not_before:
            try:
                worked = await look(batch, clock(), at)
            except Exception:  # a bug here must not end the nightly batch for good
                logger.exception("The nightly batch failed")
                worked = False
            if not worked:
                not_before = clock() + AFTER_A_PROBLEM
        await asyncio.sleep(every)

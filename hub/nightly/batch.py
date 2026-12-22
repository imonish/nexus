"""Read every waiting photo, one model at a time (NX-1304).

The laptop's GPU has 6 GB. The brain needs about 2.5 of it and the vision model more than what is
left, so they never share it:

1. receipts: PaddleOCR runs on the CPU, the brain stays and finds the fields in the text;
2. meals: the brain goes out, the vision model comes in, reads all meals and goes out again;
3. the brain comes back, also when something went wrong.

Every model is loaded once for all its photos: loading takes longer than reading one.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Any, Literal, Protocol

from mcp import Client

from hub.basket.models import BasketItem, Food, MealResult, ReceiptResult
from hub.basket.store import BasketStore
from hub.database import BasketRecord, utc_now
from hub.nightly.backends import StoredMeals, StoredPhotos, StoredReceipts
from hub.nightly.models import BatchRun, BatchStep
from hub.nightly.store import RunStore
from hub.nightly.vram import VramMeter
from hub.readers import MealReader, ReaderUnavailable, ReceiptReader
from mcp_servers.receipt import Receipt, build_receipt_server
from mcp_servers.vision import Meal, build_vision_server

logger = logging.getLogger("nexus.hub.nightly")

Changed = Callable[[BasketItem], None]


class BatchBusy(Exception):
    """The batch is running already."""


class BrainModel(Protocol):
    async def preload(self) -> None: ...

    async def unload(self) -> None: ...


def receipt_result(found: Any) -> ReceiptResult:
    receipt = Receipt.model_validate(found)
    return ReceiptResult(**receipt.model_dump())


def meal_result(found: Any) -> MealResult:
    meal = Meal.model_validate(found)
    return MealResult(
        items=[Food(name=food.name, portion=food.portion) for food in meal.foods],
        kcal_min=meal.kcal_min,
        kcal_max=meal.kcal_max,
    )


class Batch:
    def __init__(
        self,
        basket: BasketStore,
        runs: RunStore,
        receipts: ReceiptReader,
        meals: MealReader,
        brain: BrainModel,
        changed: Changed,
    ) -> None:
        self.basket, self.runs = basket, runs
        self.receipts, self.meals, self.brain = receipts, meals, brain
        self.changed = changed
        self._running = asyncio.Lock()

    @property
    def is_running(self) -> bool:
        return self._running.locked()

    async def close(self) -> None:
        """The hub stops: end the OCR process and the connections to Ollama."""
        await self.receipts.unload()
        await self.receipts.brain.close()
        await self.meals.vision.close()

    def waiting(self, before: datetime | None = None) -> list[BasketRecord]:
        return self.basket.pending_photos(before)

    async def run(self, reason: Literal["night", "asked"]) -> BatchRun | None:
        """Read what waits. None if nothing does. Raises BatchBusy."""
        if self.is_running:
            raise BatchBusy
        async with self._running:
            waiting = await asyncio.to_thread(self.waiting)
            started = utc_now()
            steps = []
            for kind, step in (("receipt", self._read_receipts), ("meal", self._read_meals)):
                records = [record for record in waiting if record.kind == kind]
                if records:
                    steps.append(await step(records))
            if not steps:
                return None
            run = BatchRun(started_at=started, finished_at=utc_now(), reason=reason, steps=steps)
            await asyncio.to_thread(self.runs.add, run)
            return run

    async def _read_receipts(self, records: list[BasketRecord]) -> BatchStep:
        step = BatchStep(kind="receipt", model=self.receipts.model)
        backend = StoredReceipts(self.basket, self.receipts)

        async def read_all() -> None:
            async with Client(build_receipt_server(backend)) as client:
                await self._read(client, "read_receipt", receipt_result, records, backend, step)
            backend.check()

        await self._with_model(step, self.receipts, read_all, self.receipts.unload)
        return step

    async def _read_meals(self, records: list[BasketRecord]) -> BatchStep:
        step = BatchStep(kind="meal", model=self.meals.model)
        backend = StoredMeals(self.basket, self.meals)

        async def read_all() -> None:
            async with Client(build_vision_server(backend)) as client:
                await self._read(client, "describe_meal", meal_result, records, backend, step)
            backend.check()

        async def swap_back() -> None:
            try:
                await self.meals.unload()
            finally:
                await self.brain.preload()

        await self.brain.unload()
        await self._with_model(step, self.meals, read_all, swap_back)
        return step

    async def _with_model(
        self,
        step: BatchStep,
        reader: ReceiptReader | MealReader,
        read_all: Callable[[], Awaitable[None]],
        unload: Callable[[], Awaitable[None]],
    ) -> None:
        """Load, read, unload, and write down how long that took and the most GPU memory used."""
        async with VramMeter() as meter:
            clock = time.perf_counter()
            try:
                await reader.load()
                step.load_seconds, clock = lap(clock)
                await read_all()
                step.read_seconds, clock = lap(clock)
            except ReaderUnavailable as exc:
                step.problem = str(exc)
                logger.warning("The %s photos wait: %s", step.kind, exc)
            finally:
                clock = time.perf_counter()
                try:
                    await unload()
                except ReaderUnavailable as exc:
                    logger.warning("Could not unload %s: %s", step.model, exc)
                step.unload_seconds, _ = lap(clock)
        step.peak_vram_mb = meter.peak_mb

    async def _read(
        self,
        client: Client,
        tool: str,
        to_result: Callable[[Any], MealResult | ReceiptResult],
        records: list[BasketRecord],
        backend: StoredPhotos,
        step: BatchStep,
    ) -> None:
        for record in records:
            answer = await client.call_tool(tool, {"item_id": record.id})
            if backend.problem is not None:
                return  # this photo and the rest wait for the next time
            changes: dict[str, str | None] = {"status": "failed"}
            if not answer.is_error:
                try:
                    result = to_result(answer.structured_content)
                    changes = {"status": "processed", "result_json": result.model_dump_json()}
                except ValueError as exc:
                    logger.warning("The %s reader gave an impossible answer: %r", step.kind, exc)
            changed = await asyncio.to_thread(self.basket.finish_photo, record.id, changes)
            if changed is None:
                continue  # the owner typed it in while the model was reading
            if changes["status"] == "processed":
                step.processed += 1
            else:
                step.failed += 1
            self.changed(BasketItem.from_record(changed))


def lap(clock: float) -> tuple[float, float]:
    now = time.perf_counter()
    return round(now - clock, 2), now

"""Tests for the nightly batch (NX-1304) and its measurements (NX-1305), with pretend models."""

from collections.abc import Awaitable, Callable, Iterator
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from hub.nightly import Batch, BatchBusy, vram
from hub.nightly.schedule import last_due, look
from hub.nightly.vram import VramMeter
from hub.readers import ReaderUnavailable
from hub.readers.model import Unreadable
from mcp_servers.receipt import Receipt
from mcp_servers.vision import Meal, SeenFood
from tests.helpers import OWNER, pair, wait_until

pytestmark = pytest.mark.anyio
JPEG = b"\xff\xd8\xff photo"
LUNCH = Meal(
    foods=[SeenFood(name="Rice", quantity=1, portion="1 bowl")], kcal_min=180, kcal_max=260
)


class Pretend:
    """The brain, or a reader. `diary` says in which order the models came and went."""

    def __init__(self, model: str, diary: list[str]) -> None:
        self.model, self.diary = model, diary
        self.during: Callable[[str], Awaitable[None]] | None = None
        self.load_error: Exception | None = None
        self.answers: list[object] = []

    def note(self, what: str) -> None:
        self.diary.append(f"{what} {self.model}")

    async def preload(self) -> None:
        self.note("load")

    async def load(self) -> None:
        self.note("load")
        if self.load_error:
            raise self.load_error

    async def unload(self) -> None:
        self.note("unload")

    async def read(self, photo: Path, *_day: date) -> object:
        self.note("read")
        if self.during:
            await self.during(photo.stem)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


@pytest.fixture(autouse=True)
def no_gpu(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(vram, "COMMAND", ("no-such-program",))


@pytest.fixture
def diary() -> list[str]:
    return []


@pytest.fixture
def batch(client: TestClient, diary: list[str]) -> Iterator[Batch]:
    """The hub's own batch with pretend models in it."""
    batch: Batch = client.app.state.batch
    real = batch.receipts, batch.meals
    batch.receipts = Pretend("ocr", diary)
    batch.meals = Pretend("vision", diary)
    batch.brain = Pretend("brain", diary)
    yield batch
    batch.receipts, batch.meals = real  # the hub closes these when it stops


def add(client: TestClient, kind: str) -> str:
    answer = client.post(
        "/basket/photo", params={"kind": kind}, content=JPEG, headers=OWNER | {"Content-Type": "x"}
    )
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def item(client: TestClient, item_id: str) -> dict:
    now = datetime.now(UTC)
    span = {"start": (now - timedelta(1)).isoformat(), "end": (now + timedelta(1)).isoformat()}
    items = client.get("/basket", params=span, headers=OWNER).json()
    return next(entry for entry in items if entry["id"] == item_id)


def receipt(amount: float = 120) -> Receipt:
    return Receipt(merchant="Book Nook", amount=amount, date=date(2026, 12, 5), category="Shopping")


async def test_each_model_is_loaded_once_and_the_brain_comes_back(
    client: TestClient, batch: Batch, diary: list[str]
) -> None:
    ids = [add(client, kind) for kind in ("meal", "receipt", "meal", "receipt")]
    batch.receipts.answers = [receipt(), Unreadable("no text")]
    batch.meals.answers = [LUNCH, LUNCH]
    run = await batch.run("night")

    assert diary == [
        *("load ocr", "read ocr", "read ocr", "unload ocr"),  # the brain stays for these
        *("unload brain", "load vision", "read vision", "read vision", "unload vision"),
        "load brain",
    ]
    assert run is not None
    assert [(step.kind, step.processed, step.failed) for step in run.steps] == [
        ("receipt", 1, 1),
        ("meal", 2, 0),
    ]
    lunch, shopping, _, broken = [item(client, item_id) for item_id in ids]
    assert (lunch["status"], lunch["result"]["kcal_max"]) == ("processed", 260)
    assert lunch["result"]["items"] == [{"name": "Rice", "portion": "1 bowl"}]
    assert (shopping["result"]["amount"], shopping["result"]["date"]) == (120.0, "2026-12-05")
    assert (broken["status"], broken["result"]) == ("failed", None)

    [saved] = client.get("/basket/runs", headers=OWNER).json()
    assert [step["model"] for step in saved["steps"]] == ["ocr", "vision"]
    assert await batch.run("night") is None  # nothing waits any more


async def test_photos_wait_when_a_model_does_not_run(
    client: TestClient, batch: Batch, diary: list[str]
) -> None:
    first, second = add(client, "meal"), add(client, "meal")
    batch.meals.answers = [LUNCH, ReaderUnavailable("Ollama is off")]
    run = await batch.run("night")
    assert (run.steps[0].processed, run.steps[0].problem) == (1, "Ollama is off")
    assert [item(client, one)["status"] for one in (first, second)] == ["processed", "pending"]
    assert diary[-2:] == ["unload vision", "load brain"]

    diary.clear()
    batch.meals.load_error = ReaderUnavailable("Not installed")
    run = await batch.run("night")
    assert run.steps[0].problem == "Not installed"
    assert diary == ["unload brain", "load vision", "unload vision", "load brain"]
    assert item(client, second)["status"] == "pending"


async def test_what_the_owner_types_meanwhile_wins(client: TestClient, batch: Batch) -> None:
    item_id = add(client, "receipt")
    typed = {**receipt(99).model_dump(mode="json")}

    async def owner_types(_photo: str) -> None:
        answer = client.patch(f"/basket/{item_id}", json={"result": typed}, headers=OWNER)
        assert answer.status_code == 200, answer.text

    batch.receipts.during = owner_types
    batch.receipts.answers = [receipt(120)]
    await batch.run("night")
    assert item(client, item_id)["result"]["amount"] == 99.0


async def test_one_run_at_a_time(client: TestClient, batch: Batch) -> None:
    add(client, "receipt")

    async def second_run(_photo: str) -> None:
        with pytest.raises(BatchBusy):
            await batch.run("asked")
        assert client.post("/basket/process", headers=OWNER).status_code == 409

    batch.receipts.during = second_run
    batch.receipts.answers = [receipt()]
    assert await batch.run("night") is not None


def test_read_now_from_the_app(client: TestClient, batch: Batch) -> None:
    phone = pair(client, "phone", kind="phone")
    assert client.post("/basket/process", headers=phone).json() == {"waiting": 0}
    item_id = add(client, "receipt")
    batch.receipts.answers = [receipt()]
    with client.websocket_connect("/ws/live", headers=phone) as live:
        assert live.receive_json()["type"] == "snapshot"
        answer = client.post("/basket/process", headers=phone)
        assert (answer.status_code, answer.json()) == (202, {"waiting": 1})
        message = live.receive_json()
        assert (message["type"], message["item"]["status"]) == ("basket", "processed")
    wait_until(lambda: bool(client.get("/basket/runs", headers=phone).json()))
    assert item(client, item_id)["result"]["merchant"] == "Book Nook"
    laptop = pair(client, "yoga")
    assert client.post("/basket/process", headers=laptop).status_code == 403


def test_the_last_two_o_clock() -> None:
    at = time(2, 0)
    morning = datetime(2026, 12, 23, 9, 30).astimezone()
    assert last_due(morning, at).replace(tzinfo=None) == datetime(2026, 12, 23, 2, 0)
    late = datetime(2026, 12, 23, 1, 59).astimezone()
    assert last_due(late, at).replace(tzinfo=None) == datetime(2026, 12, 22, 2, 0)


async def test_it_runs_at_night_or_when_the_laptop_wakes_up(
    client: TestClient, batch: Batch, diary: list[str]
) -> None:
    add(client, "receipt")
    now = datetime.now().astimezone()
    hour_ago = (now - timedelta(hours=1)).time()  # the photo is newer than that
    assert await look(batch, now, hour_ago)
    assert diary == []
    batch.receipts.answers = [ReaderUnavailable("Ollama is off"), receipt()]
    tomorrow = now + timedelta(days=1)  # it slept at 02:00 and wakes up now
    assert not await look(batch, tomorrow, hour_ago)  # False: try again in an hour, not now
    assert await look(batch, tomorrow, hour_ago)
    assert batch.waiting() == []


async def test_the_highest_memory_use(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    import sys

    said = tmp_path / "said"
    program = (
        "import sys, time, pathlib\n"
        "print(2100, 5210, '[N/A]', 2300, sep='\\n', flush=True)\n"
        f"pathlib.Path({str(said)!r}).touch()\n"
        "time.sleep(30)\n"
    )
    monkeypatch.setattr(vram, "COMMAND", (sys.executable, "-c", program))
    async with VramMeter() as meter:
        import anyio

        with anyio.fail_after(10):
            while not said.exists() or meter.peak_mb is None:
                await anyio.sleep(0.02)
    assert meter.peak_mb == 5210

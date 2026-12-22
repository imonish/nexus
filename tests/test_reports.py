"""Tests for the daily summary (NX-1401) and the weekly report (NX-1402)."""

import json
from datetime import date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from hub.database import BasketRecord, CheckInRecord, RoutineRecord
from hub.readers import JsonModel
from hub.reports.facts import rupees
from hub.reports.words import BrainWriter, is_honest
from tests.helpers import OWNER, pair

TODAY = date.today()
YESTERDAY = TODAY - timedelta(days=1)
MONDAY = TODAY - timedelta(days=TODAY.weekday())
LAST_MONDAY = MONDAY - timedelta(days=7)


class PretendWriter:
    """Writes what a test wants and counts how often it was asked."""

    def __init__(self) -> None:
        self.text: str | None = "A calm day."
        self.asked: list[list[str]] = []

    async def write(self, period: str, facts: list[str], numbers: list[str]) -> str | None:
        self.asked.append([period, *facts])
        return self.text


@pytest.fixture
def writer(client: TestClient) -> PretendWriter:
    client.app.state.reports.writer = PretendWriter()
    return client.app.state.reports.writer


def at(day: date, hour: int = 12) -> datetime:
    return datetime.combine(day, datetime.min.time()).replace(hour=hour).astimezone()


def save(client: TestClient, *records: object) -> None:
    with client.app.state.life._session() as session:
        for record in records:
            session.add(record)
        session.commit()


def photo(kind: str, day: date, result: dict, status: str = "processed") -> BasketRecord:
    from datetime import UTC
    from uuid import uuid4

    return BasketRecord(
        id=uuid4().hex,
        kind=kind,
        status=status,
        created_at=at(day).astimezone(UTC),
        by="phone",
        result_json=json.dumps(result),
    )


def meal(day: date, low: int, high: int) -> BasketRecord:
    return photo("meal", day, {"items": [], "kcal_min": low, "kcal_max": high})


def receipt(day: date, amount: float, printed: date | None = None) -> BasketRecord:
    result = {"amount": amount, "merchant": "Book Nook", "category": "Shopping"}
    return photo("receipt", day, {**result, "date": (printed or day).isoformat()})


def daily(client: TestClient, day: date = TODAY) -> dict:
    answer = client.get("/reports/daily", params={"date": day.isoformat()}, headers=OWNER)
    assert answer.status_code == 200, answer.text
    return answer.json()


def weekly(client: TestClient, start: date) -> httpx.Response:
    return client.get("/reports/weekly", params={"week_start": start.isoformat()}, headers=OWNER)


def test_a_day_is_counted_by_the_hub(client: TestClient, writer: PretendWriter) -> None:
    save(
        client,
        meal(TODAY, 300, 450),
        meal(TODAY, 500, 700),
        meal(YESTERDAY, 999, 999),
        receipt(TODAY, 349.5),
        receipt(TODAY, 100, printed=YESTERDAY),  # photographed today, paid yesterday
        photo("receipt", TODAY, {}, status="pending"),
    )
    routine = {"title": "Gym", "time": "00:00", "days": list(range(7)), "ask_checkin": True}
    client.post("/routines", json=routine, headers=OWNER)
    [checkin] = client.get("/checkins", params={"date": str(TODAY)}, headers=OWNER).json()
    client.post(f"/checkins/{checkin['id']}", json={"answer": "yes"}, headers=OWNER)
    assert client.put(f"/sleep/{TODAY}", json={"hours": 7.5}, headers=OWNER).status_code == 204

    assert daily(client) == {
        "date": TODAY.isoformat(),
        "summary": "A calm day.",
        "kcal_min": 800,
        "kcal_max": 1150,
        "spent": 349.5,
        "sleep_hours": 7.5,
        "checkins_done": 1,
        "checkins_total": 1,
    }
    assert writer.asked[0][1:] == [
        "Slept 7.5 hours",
        "Ate about 800-1,150 kcal",
        "Spent ₹349.50",
        "Did 1 of 1 check-ins",
    ]
    assert daily(client, YESTERDAY)["spent"] == 100.0


def test_the_brain_writes_once_for_the_same_facts(
    client: TestClient, writer: PretendWriter
) -> None:
    save(client, meal(TODAY, 300, 450), receipt(TODAY, 50))
    assert daily(client)["summary"] == daily(client)["summary"] == "A calm day."
    assert len(writer.asked) == 1
    save(client, receipt(TODAY, 60))
    writer.text = "Another day."
    assert daily(client)["summary"] == "Another day."


def test_without_the_brain_the_hub_says_it_plainly(
    client: TestClient, writer: PretendWriter
) -> None:
    assert daily(client)["summary"] == "Nothing logged yet today."
    save(client, meal(TODAY, 300, 450), receipt(TODAY, 1250))
    writer.text = None
    assert daily(client)["summary"] == "Ate about 300-450 kcal and spent ₹1,250."
    client.app.state.reports.brain_is_out = lambda: True  # the vision model has its place
    asked = len(writer.asked)
    assert daily(client)["summary"].startswith("Ate about")
    assert len(writer.asked) == asked


def test_a_week_with_the_gym(client: TestClient, writer: PretendWriter) -> None:
    days = [LAST_MONDAY + timedelta(days=n) for n in range(7)]
    routine = RoutineRecord(
        id="a" * 32, title="Gym", time="18:30", days="135", created_at=at(LAST_MONDAY)
    )
    deleted = CheckInRecord(routine_id="b" * 32, day=days[1], title="Read", answer="no")
    save(
        client,
        routine,
        deleted,
        CheckInRecord(routine_id="a" * 32, day=days[0], title="Gym", answer="yes"),
        CheckInRecord(routine_id="a" * 32, day=days[2], title="Gym", answer="yes"),
        meal(days[0], 1000, 1200),
        meal(days[3], 2000, 2400),
        receipt(days[6], 1500),
    )
    client.put(f"/sleep/{days[0]}", json={"hours": 6}, headers=OWNER)
    client.put(f"/sleep/{days[1]}", json={"hours": 8}, headers=OWNER)

    report = weekly(client, LAST_MONDAY).json()
    assert [day["date"] for day in report["days"]] == [day.isoformat() for day in days]
    assert report["habits"] == [
        {"title": "Gym", "done": 2, "total": 3},
        {"title": "Read", "done": 0, "total": 1},  # deleted since, but it was asked then
    ]
    assert report["days"][0]["checkins_done"] == 1
    assert writer.asked[-1] == [
        "that week",
        "Slept on average 7.0 hours a night",
        "Ate about 1,500-1,800 kcal a day",  # over the two days with meals, not over seven
        "Spent ₹1,500",
        "Gym: 2 of 3 times",
        "Read: 0 of 1 times",
        "Did 2 of 4 check-ins",
    ]


def test_weeks_and_days_without_a_report(client: TestClient, writer: PretendWriter) -> None:
    assert weekly(client, LAST_MONDAY).status_code == 404  # nothing logged
    assert weekly(client, MONDAY + timedelta(days=7)).status_code == 404  # not begun
    assert weekly(client, MONDAY + timedelta(days=1)).status_code == 422
    tomorrow = {"date": (TODAY + timedelta(days=1)).isoformat()}
    assert client.get("/reports/daily", params=tomorrow, headers=OWNER).status_code == 404
    save(client, meal(TODAY, 100, 200))
    assert len(weekly(client, MONDAY).json()["days"]) == TODAY.weekday() + 1


def test_only_the_owner_reads_reports_and_odd_sleep_is_refused(client: TestClient) -> None:
    laptop = pair(client, "yoga")
    for path in (f"/reports/daily?date={TODAY}", f"/reports/weekly?week_start={MONDAY}"):
        assert client.get(path, headers=laptop).status_code == 403
    for hours in (-1, 25, 7.1):
        answer = client.put(f"/sleep/{TODAY}", json={"hours": hours}, headers=OWNER)
        assert answer.status_code == 422


# ---- the brain's words ---------------------------------------------------------------


NUMBERS = ["7.5 hours", "1,200-1,500 kcal", "₹412", "3 of 5"]


@pytest.mark.parametrize(
    ("summary", "honest"),
    [
        ("You slept 7.5 hours and ate about 1,200–1,500 kcal.", True),  # another dash
        ("You ate 1,200 to 1,500 kcal and did 3 of 5 check-ins!", True),
        ("A quiet day.", True),
        ("You spent ₹412, and finished 3 out of 5 check-ins.", True),
        ("You did two of five check-ins.", False),  # nothing to check it by
        ("You did 13 of 5 check-ins.", False),
        ("You spent ₹412.50.", False),
        ("You slept 8 hours.", False),
        ("You spent ₹4120.", False),
        ("You did 3 of 5 check-ins, 60%.", False),
        ("You slept 7.5 hours. You should sleep more.", False),
    ],
)
def test_numbers_and_opinions_are_checked(summary: str, honest: bool) -> None:
    assert is_honest(summary, NUMBERS) is honest


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("status", "content", "written"),
    [
        (200, '{"summary": "You  slept 7.5 hours."}', "You slept 7.5 hours."),
        (200, '{"summary": "You slept 7.5 hours. How was it?"}', "You slept 7.5 hours."),
        (200, '{"summary": "You slept 7.5 hours. Have a nice day!"}', "You slept 7.5 hours."),
        (200, '{"summary": "You slept 9 hours."}', None),
        (200, '{"summary": ""}', None),
        (200, '{"summ', None),
        (500, "", None),
    ],
)
async def test_the_brain_as_a_writer(status: int, content: str, written: str | None) -> None:
    def reply(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"message": {"content": content}})

    brain = JsonModel("http://ollama", "brain", stays=True, transport=httpx.MockTransport(reply))
    assert await BrainWriter(brain).write("that day", ["Slept 7.5 hours"], NUMBERS) == written


def test_rupees_the_indian_way() -> None:
    assert [rupees(n) for n in (0.5, 412, 1250, 123456.5)] == [
        "₹0.50",
        "₹412",
        "₹1,250",
        "₹1,23,456.50",
    ]

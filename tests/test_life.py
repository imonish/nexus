"""Tests for routines (NX-1201), check-ins (NX-1203) and places (NX-1204) on the hub."""

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from hub.database import RoutineRecord
from hub.life.store import sunday_first
from tests.helpers import OWNER, pair

GYM = {"title": "Gym", "time": "18:30", "days": [1, 3, 5], "ask_checkin": True}
EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
TODAY = date.today()


def add(client: TestClient, **changes: object) -> dict:
    answer = client.post("/routines", json={**GYM, **changes}, headers=OWNER)
    assert answer.status_code == 201, answer.text
    return answer.json()


def checkins(client: TestClient, day: date = TODAY) -> list[dict]:
    answer = client.get("/checkins", params={"date": day.isoformat()}, headers=OWNER)
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_add_change_and_delete_a_routine(client: TestClient) -> None:
    gym = add(client, days=[5, 1, 3, 3])
    assert gym == {**GYM, "id": gym["id"]}
    walk = add(client, title="  Morning walk ", time="06:15")
    assert walk["title"] == "Morning walk"
    assert client.get("/routines", headers=OWNER).json() == [walk, gym]  # by time of day

    path = f"/routines/{gym['id']}"
    changed = client.put(path, json={**GYM, "time": "07:00"}, headers=OWNER).json()
    assert changed == {**gym, "time": "07:00"}
    assert client.delete(path, headers=OWNER).status_code == 204
    assert client.delete(path, headers=OWNER).status_code == 404
    assert client.put(path, json=GYM, headers=OWNER).status_code == 404
    assert client.get("/routines", headers=OWNER).json() == [walk]


@pytest.mark.parametrize(
    "wrong",
    [{"title": " "}, {"title": "x" * 61}, {"time": "24:00"}, {"time": "7:5"}, {"days": []}]
    + [{"days": [7]}, {"color": "red"}],
)
def test_odd_routines_are_refused(client: TestClient, wrong: dict) -> None:
    assert client.post("/routines", json={**GYM, **wrong}, headers=OWNER).status_code == 422


def test_answering_a_checkin(client: TestClient) -> None:
    gym = add(client, days=EVERY_DAY)
    add(client, title="Water", days=EVERY_DAY, ask_checkin=False)
    [open_one] = checkins(client)
    assert (open_one["routine_id"], open_one["answer"]) == (gym["id"], None)

    path = f"/checkins/{open_one['id']}"
    assert client.post(path, json={"answer": "no"}, headers=OWNER).json()["answer"] == "no"
    done = client.post(path, json={"answer": "yes"}, headers=OWNER).json()  # changed their mind
    assert done["answer"] == "yes"
    assert checkins(client) == [done]
    assert client.post(path, json={"answer": "maybe"}, headers=OWNER).status_code == 422


def test_only_on_its_days_and_not_before_it_was_made(client: TestClient) -> None:
    today = sunday_first(TODAY)
    other = add(client, days=[day for day in EVERY_DAY if day != today])
    assert checkins(client) == []
    assert len(checkins(client, TODAY + timedelta(days=1))) == 1
    assert checkins(client, TODAY - timedelta(days=1)) == []
    path = f"/checkins/{other['id']}_{TODAY.isoformat()}"
    assert client.post(path, json={"answer": "yes"}, headers=OWNER).status_code == 404


def test_sunday_is_day_zero() -> None:
    assert [sunday_first(date(2026, 12, 20 + n)) for n in range(7)] == EVERY_DAY


def test_answers_outlive_their_routine(client: TestClient) -> None:
    gym = add(client, days=EVERY_DAY)
    [checkin] = checkins(client)
    client.post(f"/checkins/{checkin['id']}", json={"answer": "yes"}, headers=OWNER)
    client.delete(f"/routines/{gym['id']}", headers=OWNER)
    assert checkins(client) == []  # not on the Life screen any more
    [kept] = client.app.state.life.answers(TODAY, TODAY)
    assert (kept.title, kept.answer) == ("Gym", "yes")


def test_places_are_kept_once_and_in_order(client: TestClient) -> None:
    phone = pair(client, "phone", kind="phone")
    now = datetime.now(UTC).replace(microsecond=0)
    left = {"place": "home", "event": "left", "at": (now - timedelta(minutes=50)).isoformat()}
    reached = {"place": "college", "event": "reached", "at": now.isoformat()}
    for event in (reached, left, left):  # the phone sends one twice
        assert client.post("/places/events", json=event, headers=phone).status_code == 204

    span = {
        "start": (now - timedelta(hours=1)).isoformat(),
        "end": (now + timedelta(1)).isoformat(),
    }
    found = client.get("/places/events", params=span, headers=phone).json()
    assert [(e["place"], e["event"]) for e in found] == [("home", "left"), ("college", "reached")]
    where = {**left, "latitude": 12.9}  # the hub never wants to know where home is
    assert client.post("/places/events", json=where, headers=phone).status_code == 422
    no_zone = {**left, "at": "2026-12-23T08:00:00"}
    assert client.post("/places/events", json=no_zone, headers=phone).status_code == 422


def test_old_places_are_deleted(client: TestClient) -> None:
    now = datetime.now(UTC)
    for days in (91, 0):
        event = {"place": "home", "event": "left", "at": (now - timedelta(days=days)).isoformat()}
        client.post("/places/events", json=event, headers=OWNER)
    assert (
        len(client.app.state.life.place_events(now - timedelta(days=200), datetime.now(UTC))) == 1
    )


def test_a_laptop_cannot_see_daily_life(client: TestClient) -> None:
    laptop = pair(client, "yoga")
    for path in ("/routines", f"/checkins?date={TODAY}"):
        assert client.get(path, headers=laptop).status_code == 403


def test_apps_look_again_and_the_log_names_no_routine(client: TestClient) -> None:
    with client.websocket_connect("/ws/live", headers=OWNER) as live:
        assert live.receive_json()["type"] == "snapshot"
        add(client, title="Take my medicine")
        assert live.receive_json() == {"type": "life"}
    log = client.get("/actions", headers=OWNER).text
    assert "Added a routine" in log
    assert "medicine" not in log


def test_an_old_routine_asked_on_earlier_days(client: TestClient) -> None:
    gym = add(client, days=EVERY_DAY)
    life = client.app.state.life
    with life._session() as session:
        record = session.get(RoutineRecord, gym["id"])
        record.created_at -= timedelta(days=3)
        session.add(record)
        session.commit()
    assert [len(checkins(client, TODAY - timedelta(days=n))) for n in (2, 3, 5)] == [1, 1, 0]

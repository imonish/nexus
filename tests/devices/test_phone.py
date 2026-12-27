"""Tests for the Android phone as a device (Day 6, NX-601 to NX-604).

The test plays the phone: it pairs as kind "phone", sends PhoneReports on /ws/agent or
POST /agent/report, and answers the "ring" command.
"""

import json
from collections.abc import Callable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from hub.database import utc_now
from hub.devices.protocol import PhoneBattery, PhoneLocation, PhoneReport, RingCommand, StatusReport
from hub.devices.store import Store
from tests.helpers import OWNER, hub_settings, pair

NOW = datetime(2026, 12, 20, 9, 0, tzinfo=UTC)


def phone_report(background: bool = False) -> PhoneReport:
    return PhoneReport(
        collected_at=NOW,
        model="OnePlus CPH2449",
        os_version="Android 15",
        battery=PhoneBattery(percent=57, state="charging"),
        location=PhoneLocation(latitude=12.9716, longitude=77.5946, accuracy_m=18, located_at=NOW),
        background=background,
    )


@pytest.fixture
def background() -> Iterator[Callable[..., Future]]:
    with ThreadPoolExecutor(max_workers=2) as pool:
        yield pool.submit


def device(client: TestClient, device_id: str) -> dict:
    return client.get(f"/devices/{device_id}", headers=OWNER).json()


def audit_actions(client: TestClient) -> list[tuple[str, str]]:
    return [(e["action"], e["result"]) for e in client.get("/actions", headers=OWNER).json()]


# ---- NX-601 / NX-602: the phone's report ----------------------------------------------


def test_a_phone_reports_battery_and_location_live(client: TestClient) -> None:
    phone = pair(client, "oneplus", kind="phone")
    report = phone_report()

    with client.websocket_connect("/ws/live", headers=OWNER) as live:
        live.receive_json()  # snapshot
        with client.websocket_connect("/ws/agent", headers=phone) as agent:
            assert live.receive_json()["type"] == "presence"
            agent.send_text(report.model_dump_json())
            update = live.receive_json()

    assert update["type"] == "status"
    assert PhoneReport.model_validate(update["status"]) == report
    saved = device(client, "oneplus")
    assert saved["kind"] == "phone"
    assert saved["status"]["type"] == "phone_status"
    assert saved["status"]["battery"] == {
        "percent": 57,
        "state": "charging",
        "low_power_mode": False,
    }
    assert saved["status"]["location"]["latitude"] == pytest.approx(12.9716)
    assert client.get("/devices/oneplus/status", headers=OWNER).json()["status"]["model"] == (
        "OnePlus CPH2449"
    )


def test_each_kind_may_send_only_its_own_report(client: TestClient, report: StatusReport) -> None:
    phone = pair(client, "oneplus", kind="phone")
    laptop = pair(client, "yoga")

    with client.websocket_connect("/ws/agent", headers=phone) as agent:
        agent.send_text(report.model_dump_json())  # a laptop report from a phone
    with client.websocket_connect("/ws/agent", headers=laptop) as agent:
        agent.send_text(phone_report().model_dump_json())  # a phone report from a laptop

    assert device(client, "oneplus")["status"] is None
    assert device(client, "yoga")["status"] is None


# ---- NX-604: one report over HTTP, from the background task ---------------------------


def test_the_background_task_posts_a_report_without_going_online(client: TestClient) -> None:
    phone = pair(client, "oneplus", kind="phone")

    response = client.post(
        "/agent/report", json=phone_report(background=True).model_dump(mode="json"), headers=phone
    )

    assert response.status_code == 200
    saved = device(client, "oneplus")
    assert saved["status"]["background"] is True
    assert saved["last_seen"] is not None
    assert saved["online"] is False  # online means "the hub can send it commands now"


def test_only_agents_post_reports_and_only_their_own_kind(client: TestClient) -> None:
    app = pair(client, "browser", kind="app")
    laptop = pair(client, "yoga")
    body = phone_report().model_dump(mode="json")

    assert client.post("/agent/report", json=body).status_code == 401
    assert client.post("/agent/report", json=body, headers=app).status_code == 403
    laptop_answer = client.post("/agent/report", json=body, headers=laptop)
    assert laptop_answer.status_code == 422
    assert laptop_answer.json()["detail"] == "A laptop sends a StatusReport"


# ---- the phone is also the remote control ----------------------------------------------


def test_me_tells_the_app_what_it_is(client: TestClient) -> None:
    phone = pair(client, "oneplus", kind="phone")
    app = pair(client, "browser", kind="app")

    assert client.get("/me", headers=phone).json() == {"name": "oneplus", "kind": "phone"}
    assert client.get("/me", headers=app).json() == {"name": "browser", "kind": "app"}
    assert client.get("/me", headers=OWNER).json() == {"name": "owner", "kind": "owner"}
    assert client.get("/me").status_code == 401


def test_a_phone_may_read_and_control_but_a_laptop_may_not(client: TestClient) -> None:
    phone = pair(client, "oneplus", kind="phone")
    laptop = pair(client, "yoga")

    assert client.get("/devices", headers=phone).status_code == 200
    assert client.get("/devices", headers=laptop).status_code == 403
    with client.websocket_connect("/ws/live", headers=phone) as live:
        assert live.receive_json()["type"] == "snapshot"


# ---- NX-603: ring the phone -------------------------------------------------------------


def test_ring_reaches_the_phone_and_is_audited(
    client: TestClient, background: Callable[..., Future]
) -> None:
    phone = pair(client, "oneplus", kind="phone")
    app = pair(client, "browser", kind="app")

    with client.websocket_connect("/ws/agent", headers=phone) as agent:
        ring = background(
            client.post,
            "/devices/oneplus/actions",
            json={"action": "ring_phone", "seconds": 20},
            headers=app,
        )
        command = agent.receive_json()
        assert RingCommand.model_validate(command).seconds == 20
        agent.send_text(
            json.dumps({"type": "result", "id": command["id"], "ok": True, "message": "Ringing"})
        )
        response = ring.result(5)

    assert response.status_code == 200
    assert response.json()["state"] == "done"
    assert response.json()["summary"] == "Ring oneplus for 20 s"
    assert ("action.ring_phone", "ok") in audit_actions(client)


def test_ringing_an_offline_phone_says_so(client: TestClient) -> None:
    pair(client, "oneplus", kind="phone")

    response = client.post("/devices/oneplus/actions", json={"action": "ring_phone"}, headers=OWNER)

    assert response.status_code == 503
    assert ("action.refused", "offline") in audit_actions(client)


@pytest.mark.parametrize(
    ("target", "kind", "body"),
    [
        ("yoga", "laptop", {"action": "ring_phone"}),
        ("oneplus", "phone", {"action": "kill_process", "pid": 20, "name": "chrome.exe"}),
        ("oneplus", "phone", {"action": "open_app", "app": "notepad"}),
    ],
)
def test_actions_go_only_to_the_right_kind_of_device(
    client: TestClient, target: str, kind: str, body: dict
) -> None:
    pair(client, target, kind=kind)

    response = client.post(f"/devices/{target}/actions", json=body, headers=OWNER)

    assert response.status_code == 400
    assert f"{target} is a {kind}" in response.json()["detail"]
    assert audit_actions(client)[0] == ("action.refused", "refused")


def test_a_phone_has_no_process_list(client: TestClient) -> None:
    pair(client, "oneplus", kind="phone")

    response = client.get("/devices/oneplus/processes", headers=OWNER)

    assert response.status_code == 400


def test_the_laptop_agent_refuses_to_ring() -> None:
    from agents.windows.actions import ActionRunner

    result = ActionRunner(apps={}).run(RingCommand(id="c1"))

    assert result.ok is False
    assert "cannot do 'ring'" in result.message


# ---- storage -------------------------------------------------------------------------


def test_phone_reports_are_kept_pruned_and_removed_with_the_device(tmp_path: Path) -> None:
    store = Store.from_settings(hub_settings(tmp_path))
    store.create_tables()
    store.register_device("oneplus", "phone")
    old, new = utc_now() - timedelta(days=3), utc_now()

    # The newer one first: saving also prunes now and then, which would remove the old one.
    assert store.save_report("oneplus", phone_report(background=True), new)
    assert store.save_report("oneplus", phone_report(), old)
    latest = store.latest_report("oneplus")
    assert latest is not None
    assert latest[0] == new
    assert isinstance(latest[1], PhoneReport) and latest[1].background

    assert store.prune_status(utc_now()) == 1
    assert store.remove_device("oneplus")
    assert store.latest_report("oneplus") is None
    assert not store.save_report("oneplus", phone_report(), new)


def test_a_bad_location_is_refused() -> None:
    with pytest.raises(ValueError):
        PhoneLocation(latitude=91, longitude=0, located_at=NOW)

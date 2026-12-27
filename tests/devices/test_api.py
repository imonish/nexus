"""Tests for the REST API (hub/devices/api.py), its sign-in rules and error answers."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from hub.devices.protocol import StatusReport
from hub.main import create_app
from tests.helpers import OWNER, device_headers, hub_client, hub_settings, pair, wait_until


def test_the_owner_pairs_a_device_and_gets_its_token_once(client: TestClient) -> None:
    response = client.post("/devices", json={"device_id": "yoga"}, headers=OWNER)

    assert response.status_code == 201
    body = response.json()
    assert body["device_id"] == "yoga"
    assert body["kind"] == "laptop"
    assert len(body["token"]) >= 43
    assert "token" not in client.get("/devices/yoga", headers=OWNER).text


def test_pairing_the_same_device_again_is_a_conflict_unless_replaced(client: TestClient) -> None:
    old = pair(client, "yoga")

    again = client.post("/devices", json={"device_id": "yoga"}, headers=OWNER)
    assert again.status_code == 409
    assert "replace" in again.json()["detail"]

    replaced = client.post("/devices", json={"device_id": "yoga", "replace": True}, headers=OWNER)
    assert replaced.status_code == 201
    assert client.get("/devices", headers=old).status_code == 401  # the old token is dead
    new = device_headers("yoga", replaced.json()["token"])
    assert client.get("/devices", headers=new).status_code == 403  # valid, but a laptop


@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer wrong"}, {"Authorization": "Basic abc"}],
)
def test_requests_without_a_valid_token_get_401(client: TestClient, headers: dict) -> None:
    response = client.get("/devices", headers=headers)

    assert response.status_code == 401
    assert response.json() == {"detail": "Missing or wrong token"}
    assert response.headers["www-authenticate"] == "Bearer"


def test_who_may_do_what(client: TestClient) -> None:
    laptop = pair(client, "yoga")
    app = pair(client, "phone-app", kind="app")

    assert client.get("/devices", headers=laptop).status_code == 403  # agents only send
    assert client.get("/devices", headers=app).status_code == 200
    assert client.get("/actions", headers=laptop).status_code == 403
    assert client.get("/actions", headers=app).status_code == 200  # since Day 9
    assert client.delete("/devices/yoga", headers=app).status_code == 403
    registering = client.post("/devices", json={"device_id": "x"}, headers=app)
    assert registering.status_code == 403


def test_the_example_secret_signs_nobody_in(tmp_path: Path) -> None:
    example = "change-me-to-a-long-random-string"
    with hub_client(create_app(hub_settings(tmp_path, secret=example))) as client:
        response = client.get("/devices", headers={"Authorization": f"Bearer {example}"})

    assert response.status_code == 401


def test_latest_status_and_history(client: TestClient, report: StatusReport) -> None:
    yoga = pair(client, "yoga")
    no_report = client.get("/devices/yoga/status", headers=OWNER)
    assert no_report.status_code == 404
    assert no_report.json()["detail"] == "'yoga' has not sent a report yet"

    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        agent.send_text(report.model_dump_json())
        wait_until(lambda: client.get("/devices/yoga/status", headers=OWNER).status_code == 200)

    latest = client.get("/devices/yoga/status", headers=OWNER).json()
    assert StatusReport.model_validate(latest["status"]) == report
    [point] = client.get("/devices/yoga/history", headers=OWNER).json()
    assert point["cpu_percent"] == 12.5
    assert point["battery_percent"] == 80.0
    [summary] = client.get("/devices", headers=OWNER).json()
    assert summary["online"] is False
    assert summary["last_seen"] is not None


def test_unknown_devices_and_bad_ids(client: TestClient) -> None:
    for path in ("/devices/ghost", "/devices/ghost/status", "/devices/ghost/history"):
        response = client.get(path, headers=OWNER)
        assert response.status_code == 404, path
        assert response.json() == {"detail": "No device called 'ghost'"}
    assert client.delete("/devices/ghost", headers=OWNER).status_code == 404
    assert client.get("/devices/Not%20Valid", headers=OWNER).status_code == 422
    bad = client.post("/devices", json={"device_id": "my laptop"}, headers=OWNER)
    assert bad.status_code == 422
    assert client.get("/devices/yoga/history?limit=0", headers=OWNER).status_code == 422


def test_removing_a_device_cancels_its_token(client: TestClient) -> None:
    yoga = pair(client, "yoga")

    assert client.delete("/devices/yoga", headers=OWNER).status_code == 204

    assert client.get("/devices", headers=OWNER).json() == []
    assert client.get("/devices", headers=yoga).status_code == 401


def test_every_action_is_in_the_audit_log(client: TestClient) -> None:
    pair(client, "yoga")
    client.delete("/devices/yoga", headers=OWNER)

    log = client.get("/actions", headers=OWNER).json()

    assert [(e["actor"], e["action"], e["device_id"]) for e in log] == [
        ("owner", "device.removed", "yoga"),
        ("owner", "device.registered", "yoga"),
    ]


def test_swagger_documents_every_endpoint_and_the_sign_in(client: TestClient) -> None:
    assert client.get("/docs").status_code == 200
    spec = client.get("/openapi.json").json()

    assert {
        "/devices",
        "/devices/{device_id}",
        "/devices/{device_id}/status",
        "/devices/{device_id}/history",
        "/actions",
        "/health",
    } <= set(spec["paths"])
    assert {"HTTPBearer", "APIKeyHeader"} <= set(spec["components"]["securitySchemes"])
    register = spec["paths"]["/devices"]["post"]["responses"]
    assert {"201", "401", "403", "409", "422"} <= set(register)


def test_a_bug_answers_500_with_a_plain_message(tmp_path: Path) -> None:
    app = create_app(hub_settings(tmp_path))

    @app.get("/boom")
    def boom() -> None:
        raise ValueError("secret inner detail")

    with hub_client(app, raise_server_exceptions=False) as client:
        response = client.get("/boom")

    assert response.status_code == 500
    assert response.json() == {"detail": "Internal error in the hub; the details are in its log"}
    assert "secret inner detail" not in response.text


def test_device_headers_need_both_parts(client: TestClient) -> None:
    token_only = {"Authorization": device_headers("yoga", "x")["Authorization"]}

    assert client.get("/devices", headers=token_only).status_code == 401


def test_the_audit_log_comes_in_pages(client: TestClient) -> None:
    pair(client, "yoga")
    store = client.app.state.store
    store.log("yoga", "agent.connected", "yoga")
    store.log("owner", "assistant.asked", None, "ok", "get_status")
    store.log("owner", "action.requested", "yoga", "pending", "Close x.exe (PID 1) on yoga")
    store.log("owner", "action.cancelled", "yoga", "cancelled", "Close x.exe (PID 1) on yoga")

    everything = client.get("/actions", headers=OWNER).json()
    assert [e["action"] for e in everything] == [
        "action.cancelled",
        "action.requested",
        "assistant.asked",
        "agent.connected",
        "device.registered",
    ]
    brief = client.get("/actions?brief=true&limit=1", headers=OWNER).json()
    assert [e["action"] for e in brief] == ["action.cancelled"]
    older = client.get(f"/actions?brief=true&before={brief[0]['id']}", headers=OWNER).json()
    assert [e["action"] for e in older] == ["device.registered"]

"""Tests for hub/devices.py: the agent WebSocket and GET /devices."""

import time
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from starlette.websockets import WebSocketDisconnect

from hub.config import Settings, get_settings
from hub.devices import DeviceRegistry
from hub.main import create_app
from hub.protocol import DEVICE_HEADER, StatusReport
from hub.security import device_token

SECRET = SecretStr("s" * 40)


def make_client(secret: SecretStr = SECRET) -> TestClient:
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(_env_file=None, pairing_secret=secret)
    return TestClient(app)


def signed_headers(device_id: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {device_token(SECRET, device_id)}", DEVICE_HEADER: device_id}


def list_devices(client: TestClient) -> list[dict]:
    response = client.get("/devices", headers=signed_headers("phone"))
    assert response.status_code == 200
    return response.json()


def wait_until(condition: Callable[[], bool], timeout: float = 3.0) -> None:
    """The WebSocket runs in another thread; give the hub a moment to handle a message."""
    deadline = time.monotonic() + timeout
    while not condition():
        if time.monotonic() > deadline:
            raise AssertionError("timed out waiting for the hub")
        time.sleep(0.01)


def test_paired_agent_reports_its_status(report: StatusReport) -> None:
    client = make_client()

    with client.websocket_connect("/ws/agent", headers=signed_headers("yoga")) as agent:
        agent.send_text(report.model_dump_json())
        wait_until(lambda: any(device["status"] for device in list_devices(client)))
        [yoga] = list_devices(client)
        assert yoga["device_id"] == "yoga"
        assert yoga["online"] is True
        assert yoga["last_seen"] is not None
        assert StatusReport.model_validate(yoga["status"]) == report

    wait_until(lambda: list_devices(client)[0]["online"] is False)


def test_agent_with_another_devices_token_is_refused() -> None:
    client = make_client()
    headers = {"Authorization": f"Bearer {device_token(SECRET, 'legion')}", DEVICE_HEADER: "yoga"}

    with pytest.raises(WebSocketDisconnect) as refused:
        with client.websocket_connect("/ws/agent", headers=headers):
            pass

    assert refused.value.code == 1008  # policy violation; a real client sees HTTP 403
    assert list_devices(client) == []


def test_no_device_can_connect_until_the_secret_is_set() -> None:
    client = make_client(secret=SecretStr("change-me"))
    headers = {"Authorization": "Bearer anything", DEVICE_HEADER: "yoga"}

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/agent", headers=headers):
            pass


def test_a_bad_message_is_ignored_and_the_connection_stays_open(report: StatusReport) -> None:
    client = make_client()

    with client.websocket_connect("/ws/agent", headers=signed_headers("yoga")) as agent:
        agent.send_text('{"type": "status", "cpu": "very busy"}')
        agent.send_text(report.model_dump_json())
        wait_until(lambda: any(device["status"] for device in list_devices(client)))


def test_listing_devices_needs_a_pairing_token() -> None:
    client = make_client()
    wrong = {"Authorization": "Bearer nope", DEVICE_HEADER: "phone"}

    assert client.get("/devices").status_code == 401
    assert client.get("/devices", headers=wrong).status_code == 401


def test_device_stays_online_until_its_last_connection_closes() -> None:
    registry = DeviceRegistry()
    registry.connected("yoga")
    registry.connected("yoga")  # the agent restarted before the hub saw the old socket close

    registry.disconnected("yoga")
    assert registry.summaries()[0].online

    registry.disconnected("yoga")
    assert not registry.summaries()[0].online

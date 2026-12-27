"""Tests for hub/devices/agents.py: the WebSocket agents report to, now backed by SQLite."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from hub.devices.protocol import StatusReport
from tests.helpers import OWNER, device_headers, pair, wait_until


def summaries(client: TestClient) -> list[dict]:
    return client.get("/devices", headers=OWNER).json()


def test_a_paired_agent_reports_and_the_hub_saves_it(
    client: TestClient, report: StatusReport
) -> None:
    yoga = pair(client, "yoga")

    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        agent.send_text(report.model_dump_json())
        wait_until(lambda: summaries(client)[0]["status"] is not None)
        [device] = summaries(client)
        assert device["online"] is True
        assert StatusReport.model_validate(device["status"]) == report

    def actions() -> list[str]:
        return [entry["action"] for entry in client.get("/actions", headers=OWNER).json()]

    wait_until(lambda: summaries(client)[0]["online"] is False)
    # The hub writes the audit line just after it marks the device offline.
    wait_until(lambda: actions()[0] == "agent.disconnected")
    assert actions()[:2] == ["agent.disconnected", "agent.connected"]


@pytest.mark.parametrize("who", ["wrong token", "other device's token", "app", "owner"])
def test_only_a_paired_laptop_or_phone_may_connect(client: TestClient, who: str) -> None:
    legion = pair(client, "legion")
    pair(client, "yoga")
    app = pair(client, "phone-app", kind="app")
    headers = {
        "wrong token": device_headers("yoga", "wrong"),
        "other device's token": {**legion, "X-Nexus-Device": "yoga"},
        "app": app,
        "owner": OWNER,
    }[who]

    with pytest.raises(WebSocketDisconnect) as refused:
        with client.websocket_connect("/ws/agent", headers=headers):
            pass

    assert refused.value.code == 1008  # a real client sees HTTP 403
    refusals = [e for e in client.get("/actions", headers=OWNER).json() if e["result"] == "refused"]
    assert refusals and refusals[0]["action"] == "agent.refused"


def test_a_bad_message_is_ignored_and_the_connection_stays_open(
    client: TestClient, report: StatusReport
) -> None:
    yoga = pair(client, "yoga")

    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        agent.send_text('{"type": "status", "cpu": "very busy"}')
        agent.send_text(report.model_dump_json())
        wait_until(lambda: summaries(client)[0]["status"] is not None)


def test_removing_a_device_drops_its_open_connection(
    client: TestClient, report: StatusReport
) -> None:
    yoga = pair(client, "yoga")

    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        agent.send_text(report.model_dump_json())
        wait_until(lambda: summaries(client)[0]["online"] is True)
        assert client.delete("/devices/yoga", headers=OWNER).status_code == 204
        with pytest.raises(WebSocketDisconnect) as closed:
            agent.receive_text()

    assert closed.value.code == 1008


def test_a_new_token_drops_the_connection_made_with_the_old_one(client: TestClient) -> None:
    yoga = pair(client, "yoga")

    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        wait_until(lambda: summaries(client)[0]["online"] is True)
        replaced = client.post(
            "/devices", json={"device_id": "yoga", "replace": True}, headers=OWNER
        )
        assert replaced.status_code == 201
        with pytest.raises(WebSocketDisconnect):
            agent.receive_text()

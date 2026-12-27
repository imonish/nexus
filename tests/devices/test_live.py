"""Tests for hub/devices/live.py: the live WebSocket for the app, and its building blocks."""

import asyncio
import json

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from hub.devices.live import QUEUE_SIZE, LiveFeed, Presence
from hub.devices.protocol import StatusReport
from hub.schemas import LiveDeviceRemoved
from tests.helpers import OWNER, pair


def test_the_app_gets_a_snapshot_then_every_update_as_it_happens(
    client: TestClient, report: StatusReport
) -> None:
    yoga = pair(client, "yoga")
    app = pair(client, "phone-app", kind="app")

    with client.websocket_connect("/ws/live", headers=app) as live:
        snapshot = live.receive_json()
        assert snapshot["type"] == "snapshot"
        assert [d["device_id"] for d in snapshot["devices"]] == ["phone-app", "yoga"]

        with client.websocket_connect("/ws/agent", headers=yoga) as agent:
            online = live.receive_json()
            assert (online["type"], online["device_id"], online["online"]) == (
                "presence",
                "yoga",
                True,
            )
            agent.send_text(report.model_dump_json())
            update = live.receive_json()
            assert update["type"] == "status"
            assert update["device_id"] == "yoga"
            assert StatusReport.model_validate(update["status"]) == report

        offline = live.receive_json()
        assert (offline["type"], offline["device_id"], offline["online"]) == (
            "presence",
            "yoga",
            False,
        )

        client.delete("/devices/yoga", headers=OWNER)
        assert live.receive_json() == {"type": "device_removed", "device_id": "yoga"}


@pytest.mark.parametrize("kind", [None, "laptop"])
def test_only_the_owner_and_apps_may_watch(client: TestClient, kind: str | None) -> None:
    headers = pair(client, "yoga") if kind else {"Authorization": "Bearer wrong"}

    with pytest.raises(WebSocketDisconnect) as refused:
        with client.websocket_connect("/ws/live", headers=headers):
            pass

    assert refused.value.code == 1008


def test_the_owner_may_watch(client: TestClient) -> None:
    with client.websocket_connect("/ws/live", headers=OWNER) as live:
        assert live.receive_json() == {"type": "snapshot", "devices": []}


def test_a_slow_app_loses_its_oldest_updates_not_the_newest() -> None:
    async def scenario() -> list[str]:
        feed = LiveFeed()
        queue = feed.subscribe()
        for number in range(QUEUE_SIZE + 5):
            feed.publish(LiveDeviceRemoved(device_id=f"d{number}"))
        return [json.loads(queue.get_nowait())["device_id"] for _ in range(queue.qsize())]

    received = asyncio.run(scenario())

    assert len(received) == QUEUE_SIZE
    assert received[0] == "d5"
    assert received[-1] == f"d{QUEUE_SIZE + 4}"


def test_a_device_stays_online_until_its_last_connection_closes() -> None:
    presence = Presence()
    first, second = object(), object()  # stand-ins for two WebSockets

    assert presence.connected("yoga", first)  # type: ignore[arg-type]
    assert not presence.connected("yoga", second)  # type: ignore[arg-type]
    assert not presence.disconnected("yoga", first)  # type: ignore[arg-type]
    assert presence.is_online("yoga")
    assert presence.disconnected("yoga", second)  # type: ignore[arg-type]
    assert not presence.is_online("yoga")

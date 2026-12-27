"""Tests for hub/devices/actions.py and commands.py: task manager, remote actions, confirmation
and the audit log (NX-401 to NX-404).

The test plays the agent: it connects to /ws/agent, reads the command the hub sends and
writes back a result. The HTTP request that triggered the command waits for that answer,
so it runs in a background thread while the test answers.
"""

import asyncio
import json
import time
from collections.abc import Callable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from starlette.testclient import WebSocketTestSession

from hub.devices.commands import AgentOffline, CommandBus
from hub.devices.protocol import CommandResult, ListProcessesCommand
from hub.main import create_app
from tests.helpers import OWNER, hub_client, hub_settings, pair, wait_until

PROCESSES = [
    {"pid": 10, "name": "Code.exe", "cpu_percent": 1.0, "memory_mb": 900.0},
    {"pid": 20, "name": "chrome.exe", "cpu_percent": 9.0, "memory_mb": 300.0},
    {"pid": 30, "name": "audiodg.exe", "cpu_percent": 0.0, "memory_mb": 20.0},
]
KILL = {"action": "kill_process", "pid": 20, "name": "chrome.exe"}


@pytest.fixture
def background() -> Iterator[Callable[..., Future]]:
    with ThreadPoolExecutor(max_workers=2) as pool:
        yield pool.submit


def make_client(tmp_path: Path, **settings: Any) -> TestClient:
    return hub_client(create_app(hub_settings(tmp_path, **settings)))


def answer(agent: WebSocketTestSession, ok: bool = True, **fields: Any) -> dict:
    """Read the next command the hub sent and answer it."""
    command = agent.receive_json()
    agent.send_text(json.dumps({"type": "result", "id": command["id"], "ok": ok, **fields}))
    return command


def audit(client: TestClient) -> list[tuple[str, str, str]]:
    """The audit log, newest first, without the agent's own connect/disconnect lines."""
    log = client.get("/actions", headers=OWNER).json()
    return [
        (entry["actor"], entry["action"], entry["result"])
        for entry in log
        if not entry["action"].startswith(("agent.", "device."))
    ]


def wait_for_action(client: TestClient, action: str) -> None:
    wait_until(lambda: any(entry[1] == action for entry in audit(client)))


# ---- NX-401: the process list ------------------------------------------------------


def test_lists_every_process_from_the_agent_sorted(
    client: TestClient, background: Callable[..., Future]
) -> None:
    yoga = pair(client, "yoga")
    app = pair(client, "phone-app", kind="app")
    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        by_cpu = background(client.get, "/devices/yoga/processes", headers=app)
        assert answer(agent, processes=PROCESSES)["action"] == "list_processes"
        by_name = background(client.get, "/devices/yoga/processes?sort=name&limit=2", headers=app)
        answer(agent, processes=PROCESSES)

    response = by_cpu.result(5)
    assert response.status_code == 200
    assert response.json()["process_count"] == 3
    assert [p["name"] for p in response.json()["processes"]] == [
        "chrome.exe",
        "Code.exe",
        "audiodg.exe",
    ]
    named = by_name.result(5).json()
    assert [p["name"] for p in named["processes"]] == ["audiodg.exe", "chrome.exe"]
    assert named["process_count"] == 3


def test_process_list_errors(tmp_path: Path, background: Callable[..., Future]) -> None:
    with make_client(tmp_path, command_timeout_seconds=0.2) as client:
        yoga = pair(client, "yoga")
        assert client.get("/devices/ghost/processes", headers=OWNER).status_code == 404
        offline = client.get("/devices/yoga/processes", headers=OWNER)
        assert offline.status_code == 503
        assert "offline" in offline.json()["detail"]
        with client.websocket_connect("/ws/agent", headers=yoga) as agent:
            silent = client.get("/devices/yoga/processes", headers=OWNER)
            agent.receive_json()  # the command arrived, but the test never answers
            failing = background(client.get, "/devices/yoga/processes", headers=OWNER)
            answer(agent, ok=False, message="psutil broke")
            failed = failing.result(5)
        assert client.get("/devices/yoga/processes", headers=yoga).status_code == 403

    assert silent.status_code == 504
    assert failed.status_code == 502
    assert failed.json()["detail"] == "psutil broke"


# ---- NX-402 and NX-403: actions and their confirmation -------------------------------


def test_closing_a_process_waits_for_confirmation(
    client: TestClient, background: Callable[..., Future]
) -> None:
    yoga = pair(client, "yoga")
    app = pair(client, "phone-app", kind="app")
    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        asked = client.post("/devices/yoga/actions", json=KILL, headers=app)
        assert asked.status_code == 202
        body = asked.json()
        assert body["state"] == "needs_confirmation"
        assert body["summary"] == "Close chrome.exe (PID 20) on yoga"
        assert body["expires_at"] is not None
        # Nothing reached the agent yet: the audit log has the request and nothing else.
        assert audit(client)[0] == ("phone-app", "action.requested", "pending")

        confirming = background(client.post, f"/actions/{body['action_id']}/confirm", headers=app)
        command = answer(agent, message="Closed chrome.exe (PID 20)")
        done = confirming.result(5)

    assert (command["action"], command["pid"], command["name"]) == (
        "kill_process",
        20,
        "chrome.exe",
    )
    assert done.status_code == 200
    assert done.json()["state"] == "done"
    assert done.json()["message"] == "Closed chrome.exe (PID 20)"
    assert audit(client)[:2] == [
        ("phone-app", "action.kill_process", "ok"),
        ("phone-app", "action.requested", "pending"),
    ]
    log = client.get("/actions", headers=OWNER).json()
    kill_line = next(entry for entry in log if entry["action"] == "action.kill_process")
    assert (
        kill_line["detail"]
        == "Close chrome.exe (PID 20) on yoga (confirmed): Closed chrome.exe (PID 20)"
    )
    # A confirmation works once.
    assert client.post(f"/actions/{body['action_id']}/confirm", headers=app).status_code == 404


def test_only_the_one_who_asked_can_confirm_or_cancel(client: TestClient) -> None:
    yoga = pair(client, "yoga")
    app = pair(client, "phone-app", kind="app")
    other_app = pair(client, "tablet-app", kind="app")
    with client.websocket_connect("/ws/agent", headers=yoga):
        action_id = client.post("/devices/yoga/actions", json=KILL, headers=app).json()["action_id"]

        assert client.post(f"/actions/{action_id}/confirm", headers=other_app).status_code == 403
        assert client.post(f"/actions/{action_id}/cancel", headers=OWNER).status_code == 403
        assert client.post(f"/actions/{action_id}/confirm", headers=yoga).status_code == 403

        cancelled = client.post(f"/actions/{action_id}/cancel", headers=app)
        assert cancelled.json()["state"] == "cancelled"
        assert client.post(f"/actions/{action_id}/confirm", headers=app).status_code == 404

    assert ("phone-app", "action.cancelled", "cancelled") in audit(client)
    assert ("tablet-app", "action.confirm", "refused") in audit(client)


def test_a_confirmation_expires(tmp_path: Path) -> None:
    with make_client(tmp_path, action_confirm_seconds=0.05) as client:
        yoga = pair(client, "yoga")
        with client.websocket_connect("/ws/agent", headers=yoga):
            first = client.post("/devices/yoga/actions", json=KILL, headers=OWNER).json()
            second = client.post("/devices/yoga/actions", json=KILL, headers=OWNER).json()
            time.sleep(0.1)

            late = client.post(f"/actions/{first['action_id']}/confirm", headers=OWNER)
            # Asking for a new action also clears out old, unconfirmed ones.
            client.post("/devices/yoga/actions", json=KILL, headers=OWNER)
            cleared = client.post(f"/actions/{second['action_id']}/confirm", headers=OWNER)

        assert late.status_code == 410
        assert "ask again" in late.json()["detail"]
        assert cleared.status_code == 404
        assert [e for e in audit(client) if e[1] == "action.expired"] == [
            ("owner", "action.expired", "expired")
        ] * 2


def test_opening_an_app_runs_at_once(client: TestClient, background: Callable[..., Future]) -> None:
    yoga = pair(client, "yoga")
    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        opening = background(
            client.post,
            "/devices/yoga/actions",
            json={"action": "open_app", "app": "notepad"},
            headers=OWNER,
        )
        command = answer(agent, message="Opened notepad")
        response = opening.result(5)

    assert command == {
        "type": "command",
        "id": command["id"],
        "action": "open_app",
        "app": "notepad",
    }
    assert response.status_code == 200
    assert response.json()["state"] == "done"
    assert audit(client)[0] == ("owner", "action.open_app", "ok")


def test_the_agents_refusal_is_reported_and_logged(
    client: TestClient, background: Callable[..., Future]
) -> None:
    yoga = pair(client, "yoga")
    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        opening = background(
            client.post,
            "/devices/yoga/actions",
            json={"action": "open_app", "app": "games"},
            headers=OWNER,
        )
        answer(agent, ok=False, message="'games' is not in AGENT_APPS on this laptop")
        response = opening.result(5)

    assert response.json()["state"] == "failed"
    assert "AGENT_APPS" in response.json()["message"]
    assert audit(client)[0] == ("owner", "action.open_app", "error")


def test_an_agent_that_does_not_answer_fails_the_action(tmp_path: Path) -> None:
    with make_client(tmp_path, command_timeout_seconds=0.2) as client:
        yoga = pair(client, "yoga")
        with client.websocket_connect("/ws/agent", headers=yoga):
            response = client.post(
                "/devices/yoga/actions",
                json={"action": "open_app", "app": "notepad"},
                headers=OWNER,
            )
        assert response.json()["state"] == "failed"
        assert "may still have done it" in response.json()["message"]
        assert audit(client)[0] == ("owner", "action.open_app", "error")


@pytest.mark.parametrize("name", ["csrss.exe", "LSASS.EXE", "svchost.exe"])
def test_system_processes_are_never_closed(client: TestClient, name: str) -> None:
    yoga = pair(client, "yoga")
    with client.websocket_connect("/ws/agent", headers=yoga):
        response = client.post(
            "/devices/yoga/actions",
            json={"action": "kill_process", "pid": 700, "name": name},
            headers=OWNER,
        )

    assert response.status_code == 403
    assert audit(client)[0] == ("owner", "action.refused", "refused")


def test_actions_need_an_online_device_and_the_right_caller(client: TestClient) -> None:
    yoga = pair(client, "yoga")

    offline = client.post("/devices/yoga/actions", json=KILL, headers=OWNER)
    assert offline.status_code == 503
    assert audit(client)[0] == ("owner", "action.refused", "offline")
    assert client.post("/devices/ghost/actions", json=KILL, headers=OWNER).status_code == 404
    assert client.post("/devices/yoga/actions", json=KILL, headers=yoga).status_code == 403
    assert client.post("/devices/yoga/actions", json=KILL).status_code == 401
    bad = {"action": "open_app", "app": "C:\\Windows\\System32\\cmd.exe"}
    assert client.post("/devices/yoga/actions", json=bad, headers=OWNER).status_code == 422
    unknown = {"action": "format_disk"}
    assert client.post("/devices/yoga/actions", json=unknown, headers=OWNER).status_code == 422
    assert client.post("/actions/nope/confirm", headers=OWNER).status_code == 404


def test_apps_watching_live_see_each_step(client: TestClient) -> None:
    yoga = pair(client, "yoga")
    with client.websocket_connect("/ws/agent", headers=yoga):
        with client.websocket_connect("/ws/live", headers=OWNER) as live:
            assert live.receive_json()["type"] == "snapshot"
            action_id = client.post("/devices/yoga/actions", json=KILL, headers=OWNER).json()[
                "action_id"
            ]
            client.post(f"/actions/{action_id}/cancel", headers=OWNER)

            asked, cancelled = live.receive_json(), live.receive_json()

    assert (asked["type"], asked["state"], asked["by"]) == ("action", "needs_confirmation", "owner")
    assert (cancelled["action_id"], cancelled["state"]) == (action_id, "cancelled")


def test_swagger_documents_the_new_endpoints(client: TestClient) -> None:
    paths = client.get("/openapi.json").json()["paths"]

    assert "/devices/{device_id}/processes" in paths
    assert {"200", "202", "503"} <= set(paths["/devices/{device_id}/actions"]["post"]["responses"])
    assert "410" in paths["/actions/{action_id}/confirm"]["post"]["responses"]
    assert "/actions/{action_id}/cancel" in paths


# ---- the command bus itself ----------------------------------------------------------


class FakeSocket:
    def __init__(self) -> None:
        self.sent: list[str] = []

    async def send_text(self, text: str) -> None:
        self.sent.append(text)


def test_a_device_cannot_answer_another_devices_command() -> None:
    async def scenario() -> tuple[bool, bool, CommandResult]:
        bus = CommandBus(timeout=1)
        bus.attach("yoga", FakeSocket())  # type: ignore[arg-type]
        command = ListProcessesCommand(id="abc")
        waiting = asyncio.create_task(bus.send("yoga", command))
        await asyncio.sleep(0)
        forged = bus.resolve("legion", CommandResult(id="abc", ok=True, message="forged"))
        real = bus.resolve("yoga", CommandResult(id="abc", ok=True, message="real"))
        return forged, real, await waiting

    forged, real, result = asyncio.run(scenario())

    assert (forged, real, result.message) == (False, True, "real")


def test_waiting_commands_fail_when_the_agent_disconnects() -> None:
    async def scenario() -> BaseException | None:
        bus = CommandBus(timeout=5)
        socket = FakeSocket()
        bus.attach("yoga", socket)  # type: ignore[arg-type]
        waiting = asyncio.create_task(bus.send("yoga", ListProcessesCommand(id="abc")))
        await asyncio.sleep(0)
        bus.detach("yoga", socket)  # type: ignore[arg-type]
        try:
            await waiting
        except AgentOffline as exc:
            return exc
        return None

    assert isinstance(asyncio.run(scenario()), AgentOffline)

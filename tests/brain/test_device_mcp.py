"""Tests for the device MCP server (NX-701), called through a real MCP client in memory."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from mcp import Client

from hub.devices.protocol import PhoneBattery, PhoneReport, ProcessInfo, StatusReport
from hub.schemas import ActionRequest, ActionResponse, DeviceSummary
from mcp_servers.device import DeviceError, build_device_server
from mcp_servers.device.text import describe_device, duration, match_name

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


def running(pid: int, name: str, cpu: float, memory: float, started: float | None) -> ProcessInfo:
    return ProcessInfo(pid=pid, name=name, cpu_percent=cpu, memory_mb=memory, started_at=started)


PROCESSES = [
    running(20, "chrome.exe", 4.0, 900.0, 200.0),  # a tab: bigger, but younger
    running(21, "chrome.exe", 1.0, 300.0, 100.0),  # the main process
    running(30, "Code.exe", 2.0, 2000.0, 50.0),
    running(40, "steam.exe", 0.0, 80.0, 60.0),
    running(41, "steamwebhelper.exe", 0.0, 90.0, 61.0),
]


class FakeHub:
    """Stands in for the hub: remembers what the tools asked for."""

    def __init__(self, devices: list[DeviceSummary]) -> None:
        self._devices = devices
        self.scenes: list[str] = []
        self.asked: list[tuple[str, ActionRequest]] = []
        self.offline = False

    async def devices(self) -> list[DeviceSummary]:
        return self._devices

    async def processes(self, device_id: str) -> list[ProcessInfo]:
        if self.offline:
            raise DeviceError(f"'{device_id}' is offline: its agent is not connected")
        return PROCESSES

    async def act(self, device_id: str, request: ActionRequest) -> ActionResponse:
        self.asked.append((device_id, request))
        risky = request.action == "kill_process"
        return ActionResponse(
            action_id="a1",
            device_id=device_id,
            action=request.action,
            summary=f"{request.action} on {device_id}",
            state="needs_confirmation" if risky else "done",
            message="" if risky else "Opened notepad",
        )


@pytest.fixture
def hub(report: StatusReport) -> FakeHub:
    phone = PhoneReport(collected_at=NOW, battery=PhoneBattery(percent=67, state="charging"))
    laptop = report.model_copy(update={"apps": ["calculator", "notepad"]})
    return FakeHub(
        [
            DeviceSummary(device_id="legion", kind="laptop", online=True, status=laptop),
            DeviceSummary(device_id="phone", kind="phone", online=True, status=phone),
            DeviceSummary(device_id="browser", kind="app", online=False),
        ]
    )


def call(hub: FakeHub, tool: str, **arguments: Any) -> tuple[bool, str]:
    """(worked, text) of one tool call through MCP."""

    async def run() -> tuple[bool, str]:
        async with Client(build_device_server(hub)) as client:
            result = await client.call_tool(tool, arguments)
            # The SDK puts this in front of an error; the brain takes it off too.
            text = result.content[0].text.removeprefix(f"Error executing tool {tool}: ")
            return not result.is_error, text

    return asyncio.run(run())


def test_offers_exactly_these_tools(hub: FakeHub) -> None:
    async def names() -> list[str]:
        async with Client(build_device_server(hub)) as client:
            return [tool.name for tool in (await client.list_tools()).tools]

    four = ["get_status", "list_processes", "open_app", "close_app"]
    assert asyncio.run(names()) == four
    hub.scenes = ["home"]
    assert asyncio.run(names()) == [*four, "run_scene"]


def test_runs_a_scene_by_its_name(hub: FakeHub) -> None:
    hub.scenes = ["home", "focus"]
    assert call(hub, "run_scene", scene="Home")[0]
    device_id, request = hub.asked[0]
    assert (device_id, request.action, request.scene) == ("legion", "run_scene", "home")
    ok, text = call(hub, "run_scene", scene="party")
    assert (ok, text) == (False, "There is no scene called 'party'. Scenes: home, focus.")


def test_status_of_one_device_and_of_all(hub: FakeHub) -> None:
    ok, laptop = call(hub, "get_status", device="Legion")
    assert ok
    assert "battery 80%, not plugged in, not charging, running on battery" in laptop
    assert "CPU 12%" in laptop
    ok, everything = call(hub, "get_status")
    assert "legion (laptop) is online" in everything
    assert (
        "phone (phone) is online: battery 67%, plugged in and charging, running on mains power."
        in everything
    )
    assert "browser" not in everything  # a remote control, not a machine


def test_unknown_device_names_the_real_ones(hub: FakeHub) -> None:
    ok, text = call(hub, "get_status", device="yoga")
    assert not ok
    assert "Known devices: legion, phone" in text


def test_processes_are_grouped_per_app_in_both_orders(hub: FakeHub) -> None:
    ok, text = call(hub, "list_processes", device="my laptop")
    assert ok
    cpu, memory, total = text.splitlines()
    assert cpu.startswith("Most CPU on legion: chrome.exe 5.0%, Code.exe 2.0%")
    assert memory.startswith("Most memory on legion: Code.exe 2000 MB, chrome.exe 1200 MB")
    assert total == "In total legion uses 12% of its CPU and 50% of its memory."
    assert call(hub, "list_processes", app="VS Code")[1].startswith("Yes, Code.exe is running")
    assert call(hub, "list_processes", app="spotify")[1] == "No, spotify is not running on legion."


def test_open_app_only_from_the_laptops_own_list(hub: FakeHub) -> None:
    assert call(hub, "open_app", app="Notepad", device="legion") == (True, "Opened notepad")
    ok, text = call(hub, "open_app", app="powershell")
    assert not ok
    assert "It can open: calculator, notepad" in text
    assert [(d, r.app) for d, r in hub.asked] == [("legion", "notepad")]


def test_close_app_asks_first_and_picks_the_main_process(hub: FakeHub) -> None:
    ok, text = call(hub, "close_app", app="Google Chrome")
    assert ok
    assert text.startswith("Not closed yet.")
    device_id, request = hub.asked[0]
    assert (device_id, request.pid, request.name) == ("legion", 21, "chrome.exe")


def test_close_app_that_is_not_running_or_not_clear(hub: FakeHub) -> None:
    assert call(hub, "close_app", app="spotify") == (False, "'spotify' is not running on legion.")
    ok, text = call(hub, "close_app", app="stea")
    assert not ok
    assert "steam.exe, steamwebhelper.exe" in text
    assert hub.asked == []


@pytest.mark.parametrize("app", ["lock", "shutdown", "Restart", "legion", "laptop"])
def test_close_app_is_not_a_way_to_switch_a_device_off(hub: FakeHub, app: str) -> None:
    ok, text = call(hub, "close_app", app=app)
    assert not ok
    assert text == "Nexus cannot lock, restart or shut down a device yet."
    assert hub.asked == []


def test_a_phone_has_no_apps_to_close_and_offline_is_said(hub: FakeHub) -> None:
    hub.offline = True
    ok, text = call(hub, "close_app", app="chrome")
    assert not ok
    assert "offline" in text


def test_two_laptops_online_means_asking_which(hub: FakeHub, report: StatusReport) -> None:
    hub._devices.append(DeviceSummary(device_id="yoga", online=True, status=report))
    ok, text = call(hub, "list_processes")
    assert not ok
    assert text.startswith("Which device?")


def test_offline_device_tells_when_it_was_last_seen(report: StatusReport) -> None:
    device = DeviceSummary(
        device_id="yoga", online=False, last_seen=NOW - timedelta(hours=3), status=report
    )
    assert describe_device(device, NOW) == (
        "yoga (laptop) is offline, last seen 3 hours ago. "
        "Its last known battery was 80%, not plugged in, not charging, running on battery."
    )


def test_small_helpers() -> None:
    assert duration(30) == "less than a minute"
    assert duration(2 * 86_400 + 6 * 3_600 + 60) == "2 days 6 hours"
    assert match_name("the notepad app", ["notepad", "calculator"]) == "notepad"
    assert match_name("", ["notepad"]) is None

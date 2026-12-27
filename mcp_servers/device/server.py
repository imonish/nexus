"""The device MCP server (NX-701): five tools over the hub's devices.

- get_status      battery, CPU, memory and online state;
- list_processes  the busiest apps on a laptop;
- open_app        start an app from the laptop's own AGENT_APPS list;
- close_app       propose closing an app; the owner must confirm it with the PIN;
- run_scene       run a scene from the hub's SCENES list, e.g. "home" (NX-901).

The server decides nothing about safety itself. It works through a DeviceBackend, which the
hub gives it for one signed-in caller (hub/brain/devices.py). So the model never sees a
token, cannot pretend to be another device, and every action passes the same checks as the
app's buttons.

Tools answer in short plain English, not JSON: a 3B model repeats a sentence correctly much
more often than it reads numbers out of nested JSON, and it costs fewer tokens.
"""

from typing import Annotated, Protocol

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field

from hub.devices.protocol import ProcessInfo
from hub.schemas import (
    ActionRequest,
    ActionResponse,
    DeviceSummary,
    KillProcessRequest,
    OpenAppRequest,
    RunSceneRequest,
)
from mcp_servers.device.text import (
    describe_device,
    describe_processes,
    find_app,
    group_by_app,
    is_device_action,
    match_name,
)


class DeviceError(Exception):
    """The hub refused, or the device could not answer. The message is safe to show."""


class DeviceBackend(Protocol):
    """What the tools need from the hub, already tied to the person who is asking."""

    scenes: list[str]  # the names of the scenes there are

    async def devices(self) -> list[DeviceSummary]: ...

    async def processes(self, device_id: str) -> list[ProcessInfo]: ...

    async def act(self, device_id: str, request: ActionRequest) -> ActionResponse: ...


Device = Annotated[
    str, Field(description="Device name, e.g. 'legion'. Leave empty if the user named none.")
]
App = Annotated[str, Field(description="App name as the user said it, e.g. 'notepad'")]

LAPTOP_WORDS = frozenset({"laptop", "computer", "pc", "my laptop", "my computer", "my pc"})
PHONE_WORDS = frozenset({"my phone", "mobile", "my mobile", "android"})


def choose_device(devices: list[DeviceSummary], wanted: str, kind: str | None) -> DeviceSummary:
    """The device the user means. With no name, the only one that fits (online ones first)."""
    machines = [d for d in devices if d.kind != "app"]
    text = wanted.strip().lower()
    for device in machines:
        if text == device.device_id:
            return device
    if text in LAPTOP_WORDS or text in PHONE_WORDS:
        kind = "laptop" if text in LAPTOP_WORDS else "phone"
        text = ""
    known = ", ".join(d.device_id for d in machines) or "none"
    if text:
        named = [d for d in machines if d.device_id in text.split()]  # "legion laptop"
        if len(named) == 1:
            return named[0]
        raise ToolError(f"There is no device called '{wanted}'. Known devices: {known}.")
    fitting = [d for d in machines if kind is None or d.kind == kind]
    online = [d for d in fitting if d.online]
    for group in (online, fitting):
        if len(group) == 1:
            return group[0]
    if not fitting:
        raise ToolError(f"No {kind or 'device'} is paired. Known devices: {known}.")
    raise ToolError(f"Which device? Known devices: {', '.join(d.device_id for d in fitting)}.")


def build_device_server(backend: DeviceBackend) -> MCPServer:
    server = MCPServer("nexus-device", log_level=None)

    async def pick(wanted: str, kind: str | None = None) -> DeviceSummary:
        return choose_device(await backend.devices(), wanted, kind)

    async def refuse_device_action(app: str) -> None:
        if is_device_action(app, [d.device_id for d in await backend.devices()]):
            raise ToolError("Nexus cannot lock, restart or shut down a device yet.")

    @server.tool()
    async def get_status(device: Device = "") -> str:
        """Read battery, charging, CPU, memory, disk, uptime and whether devices are online.
        Leave device empty to read all devices."""
        if device.strip():
            return describe_device(await pick(device))
        machines = [d for d in await backend.devices() if d.kind != "app"]
        if not machines:
            return "No devices are paired with this hub yet."
        return "\n".join(describe_device(d) for d in machines)

    @server.tool()
    async def list_processes(
        device: Device = "",
        app: Annotated[
            str, Field(description="Only this app, to check if it is running. Usually empty.")
        ] = "",
    ) -> str:
        """List the apps running on a laptop: which use the most CPU and which the most memory
        (RAM). Or check whether one app is running."""
        laptop = await pick(device, "laptop")
        try:
            processes = await backend.processes(laptop.device_id)
        except DeviceError as exc:
            raise ToolError(str(exc)) from None
        return describe_processes(laptop, processes, app)

    @server.tool()
    async def open_app(app: App, device: Device = "") -> str:
        """Open (start, launch) an app on a laptop."""
        await refuse_device_action(app)
        laptop = await pick(device, "laptop")
        allowed = list(getattr(laptop.status, "apps", []))
        name = match_name(app, allowed)
        if name is None:
            raise ToolError(
                f"'{app}' is not on the list of apps {laptop.device_id} may open. "
                f"It can open: {', '.join(allowed) or 'nothing yet'}."
            )
        result = await act(laptop.device_id, OpenAppRequest(action="open_app", app=name))
        return result.message or result.summary

    @server.tool()
    async def close_app(app: App, device: Device = "") -> str:
        """Close (quit, stop, kill) a running app on a laptop. The user is asked to confirm."""
        await refuse_device_action(app)
        laptop = await pick(device, "laptop")
        try:
            groups = group_by_app(await backend.processes(laptop.device_id))
        except DeviceError as exc:
            raise ToolError(str(exc)) from None
        found = find_app(app, groups)
        if isinstance(found, list):
            if found:
                raise ToolError(f"Several apps match '{app}': {', '.join(found)}. Which one?")
            raise ToolError(f"'{app}' is not running on {laptop.device_id}.")
        main = found.main
        request = KillProcessRequest(action="kill_process", pid=main.pid, name=main.name)
        result = await act(laptop.device_id, request)
        if result.state == "needs_confirmation":
            return f"Not closed yet. Waiting for the user to confirm: {result.summary}."
        return result.message or result.summary

    if backend.scenes:  # without scenes the model does not need to know the word

        @server.tool()
        async def run_scene(
            scene: Annotated[
                str, Field(description=f"One of: {', '.join(backend.scenes)}. 'I'm home' is home.")
            ],
            device: Device = "",
        ) -> str:
            """Run a scene on a laptop: a saved set of steps, such as opening the work apps."""
            name = match_name(scene, backend.scenes)
            if name is None:
                raise ToolError(
                    f"There is no scene called '{scene}'. Scenes: {', '.join(backend.scenes)}."
                )
            laptop = await pick(device, "laptop")
            result = await act(laptop.device_id, RunSceneRequest(action="run_scene", scene=name))
            return result.message or result.summary

    async def act(device_id: str, request: ActionRequest) -> ActionResponse:
        try:
            result = await backend.act(device_id, request)
        except DeviceError as exc:
            raise ToolError(str(exc)) from None
        if result.state == "failed":
            raise ToolError(result.message or f"Failed: {result.summary}")
        return result

    return server

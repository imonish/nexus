"""The messages agents and the hub send each other, shared by both sides.

Agent -> hub: a StatusReport (laptop) or PhoneReport (phone, Day 6) every few seconds, and a
CommandResult for each command.
Hub -> agent (Day 4): commands such as "list processes", "close this process", or for a
phone "ring" (Day 6).

Both sides build these Pydantic models and send them as JSON over one WebSocket. Because
both import this one file, a field cannot be renamed on one side only. The Android agent
(TypeScript, Sprint 2) will mirror these fields.
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, TypeAdapter

# HTTP header in which an agent says which device it is; its pairing token proves it.
DEVICE_HEADER = "X-Nexus-Device"
# Device ids: lowercase letters, digits and dashes, e.g. "legion", "yoga", "phone".
DEVICE_ID_PATTERN = r"^[a-z0-9][a-z0-9-]{0,31}$"
# Names the hub uses itself: a device called "owner" could answer for the real owner, because
# a waiting action belongs to the name that asked for it.
RESERVED_DEVICE_IDS = frozenset({"owner"})
# Names of the apps an agent may open (its AGENT_APPS list), e.g. "notepad", same shape.
APP_NAME_PATTERN = DEVICE_ID_PATTERN
AppName = Annotated[str, StringConstraints(pattern=APP_NAME_PATTERN)]

# Processes Nexus never closes, checked by the hub and again by the agent: Windows needs
# them, and closing one can crash or log out the laptop. Lower case.
PROTECTED_PROCESSES = frozenset(
    {
        "system",
        "secure system",
        "registry",
        "memory compression",
        "memcompression",  # its name on Windows 11
        "smss.exe",
        "csrss.exe",
        "wininit.exe",
        "winlogon.exe",
        "services.exe",
        "lsass.exe",
        "lsaiso.exe",
        "svchost.exe",
        "dwm.exe",
        "fontdrvhost.exe",
        "tailscaled.exe",  # Nexus itself reaches the laptop through Tailscale
    }
)


class BatteryStatus(BaseModel):
    percent: float = Field(ge=0, le=100)
    # On mains power. psutil cannot tell "charging" apart from "plugged in and full".
    plugged_in: bool
    minutes_left: int | None = None  # None when plugged in, or when Windows does not know


class SystemStatus(BaseModel):
    hostname: str = Field(max_length=255)
    cpu_percent: float = Field(ge=0, le=100)  # whole CPU, average since the last report
    cpu_count: int = Field(ge=1)  # logical cores
    ram_total_mb: int = Field(ge=0)
    ram_used_mb: int = Field(ge=0)
    ram_percent: float = Field(ge=0, le=100)
    disk_total_gb: float = Field(ge=0)  # the Windows drive, usually C:
    disk_used_gb: float = Field(ge=0)
    disk_percent: float = Field(ge=0, le=100)
    uptime_seconds: int = Field(ge=0)
    battery: BatteryStatus | None = None  # None on a PC without a battery


class ProcessInfo(BaseModel):
    pid: int = Field(ge=0)
    name: str = Field(max_length=260)
    cpu_percent: float = Field(ge=0)  # share of the whole CPU, like Task Manager shows
    memory_mb: float = Field(ge=0)  # working set: the RAM the process is using now
    # When it started, in seconds since 1970; None if Windows would not say. Chrome and other
    # apps run as many processes with one name: the oldest is the main one (Day 7, close_app).
    started_at: float | None = None


class StatusReport(BaseModel):
    """What an agent sends to the hub every few seconds."""

    type: Literal["status"] = "status"
    collected_at: datetime  # the agent's clock, in UTC
    system: SystemStatus
    process_count: int = Field(ge=0)  # every running process
    # Only the busiest few, highest CPU first.
    top_processes: list[ProcessInfo] = Field(max_length=100)
    # The apps this agent may open (its AGENT_APPS names), so the phone can show buttons.
    apps: list[AppName] = Field(default_factory=list, max_length=100)


# ---- the Android phone's own report (Day 6) ------------------------------------------


class PhoneBattery(BaseModel):
    percent: float = Field(ge=0, le=100)
    # Android tells these apart, unlike psutil on Windows. "not_charging": plugged in, but
    # the phone holds the charge (e.g. battery protection stops at 80 %).
    state: Literal["charging", "full", "not_charging", "unplugged", "unknown"] = "unknown"
    low_power_mode: bool = False  # battery saver on


class PhoneLocation(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0)  # radius: the phone is within this
    located_at: datetime  # when the phone measured it; it can be older than the report


class PhoneReport(BaseModel):
    """What the Nexus app on an Android phone sends about the phone itself (NX-601, NX-602).

    A phone app cannot read CPU or RAM like psutil does, so it has its own report.
    """

    type: Literal["phone_status"] = "phone_status"
    collected_at: datetime  # the phone's clock, in UTC
    model: str = Field(default="", max_length=80)  # e.g. "OnePlus CPH2449"
    os_version: str = Field(default="", max_length=40)  # e.g. "Android 15"
    battery: PhoneBattery | None = None
    location: PhoneLocation | None = None  # None until the owner allows location
    # True when the background task sent it while the app was closed (NX-604).
    background: bool = False


# A device's latest report: a laptop's StatusReport or a phone's PhoneReport.
DeviceReport = Annotated[StatusReport | PhoneReport, Field(discriminator="type")]


# ---- commands (hub -> agent) and their results (agent -> hub), Day 4 -------------


class _Command(BaseModel):
    type: Literal["command"] = "command"
    id: str = Field(min_length=1, max_length=64)  # the result carries the same id back


class ListProcessesCommand(_Command):
    action: Literal["list_processes"] = "list_processes"


class KillProcessCommand(_Command):
    action: Literal["kill_process"] = "kill_process"
    pid: int = Field(ge=1)
    # The agent checks that the PID still belongs to this name: Windows reuses PIDs, and
    # the list the owner looked at may be a minute old.
    name: str = Field(min_length=1, max_length=260)


class OpenAppCommand(_Command):
    action: Literal["open_app"] = "open_app"
    app: AppName  # a name from the agent's AGENT_APPS list, never a path or a command line


class RingCommand(_Command):
    """Phones only (NX-603): play a loud alarm and vibrate, to find a lost phone."""

    action: Literal["ring"] = "ring"
    seconds: int = Field(default=30, ge=5, le=120)


AgentCommand = Annotated[
    ListProcessesCommand | KillProcessCommand | OpenAppCommand | RingCommand,
    Field(discriminator="action"),
]


class CommandResult(BaseModel):
    """The agent's answer to one command."""

    type: Literal["result"] = "result"
    id: str = Field(min_length=1, max_length=64)
    ok: bool
    # One line for a person, e.g. "Closed notepad.exe (PID 4321)".
    message: str = Field(default="", max_length=2000)
    # The answer to list_processes.
    processes: list[ProcessInfo] | None = Field(default=None, max_length=10_000)


AgentMessage = Annotated[StatusReport | PhoneReport | CommandResult, Field(discriminator="type")]

# Which report each kind of device sends; anything else from it is ignored.
REPORT_TYPE_OF_KIND = {"laptop": StatusReport, "phone": PhoneReport}

COMMAND_ADAPTER: TypeAdapter[AgentCommand] = TypeAdapter(AgentCommand)
AGENT_MESSAGE_ADAPTER: TypeAdapter[AgentMessage] = TypeAdapter(AgentMessage)
DEVICE_REPORT_ADAPTER: TypeAdapter[DeviceReport] = TypeAdapter(DeviceReport)

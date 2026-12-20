"""Request and response models of the hub's REST API and live WebSocket.

These are what the phone app (Day 5) will read. The messages agents send are in protocol.py.
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from hub.protocol import DEVICE_ID_PATTERN, AppName, ProcessInfo, StatusReport

# "laptop" and "phone" run agents and send status; "app" is a client that reads it.
DeviceKind = Literal["laptop", "phone", "app"]
DeviceId = Annotated[str, StringConstraints(pattern=DEVICE_ID_PATTERN)]


class ErrorResponse(BaseModel):
    """The body of every error the hub returns on purpose (4xx and 500)."""

    detail: str = Field(examples=["No device called 'yoga'"])


class RegisterRequest(BaseModel):
    device_id: DeviceId = Field(examples=["yoga"])
    kind: DeviceKind = "laptop"
    # true gives an already paired device a new token; its old token stops working.
    replace: bool = False


class RegisterResponse(BaseModel):
    device_id: str
    kind: DeviceKind
    token: str = Field(description="Shown only now. The hub keeps only its hash.")


class DeviceSummary(BaseModel):
    """One device, with its latest status if it has sent one."""

    device_id: str
    kind: DeviceKind = "laptop"
    online: bool
    created_at: datetime | None = None
    last_seen: datetime | None = None  # the hub's clock: when the latest report arrived
    status: StatusReport | None = None


class LatestStatus(BaseModel):
    device_id: str
    received_at: datetime
    status: StatusReport


class StatusPoint(BaseModel):
    """One report, reduced to the numbers a chart needs."""

    received_at: datetime
    cpu_percent: float
    ram_percent: float
    disk_percent: float
    battery_percent: float | None = None
    plugged_in: bool | None = None


class ActionEntry(BaseModel):
    """One line of the audit log."""

    at: datetime
    actor: str
    action: str
    device_id: str | None = None
    result: str
    detail: str = ""


# ---- task manager and remote actions (Day 4) ---------------------------------------


class ProcessList(BaseModel):
    device_id: str
    process_count: int  # every process on the device, before `limit`
    processes: list[ProcessInfo]


class KillProcessRequest(BaseModel):
    """Close a process. Risky: it waits for a confirmation, then the agent ends it at once
    (unsaved work in it is lost)."""

    action: Literal["kill_process"]
    pid: int = Field(ge=1, examples=[4321])
    name: str = Field(
        min_length=1,
        max_length=260,
        examples=["notepad.exe"],
        description="The process name from the list. The agent refuses if the PID now "
        "belongs to another program.",
    )


class OpenAppRequest(BaseModel):
    """Open an app from the laptop's AGENT_APPS list. Not risky: it runs at once."""

    action: Literal["open_app"]
    app: AppName = Field(examples=["notepad"])


ActionRequest = Annotated[KillProcessRequest | OpenAppRequest, Field(discriminator="action")]

ActionState = Literal["needs_confirmation", "done", "failed", "cancelled"]


class ActionResponse(BaseModel):
    action_id: str
    device_id: str
    action: str
    summary: str = Field(examples=["Close notepad.exe (PID 4321) on yoga"])
    state: ActionState
    message: str = ""  # the agent's answer, or why it failed
    # Only while it needs confirmation: confirm before this time, or ask again.
    expires_at: datetime | None = None


# ---- messages on the live WebSocket /ws/live (hub -> app) ------------------------


class LiveSnapshot(BaseModel):
    """Sent first, right after the app connects: every device as it is now."""

    type: Literal["snapshot"] = "snapshot"
    devices: list[DeviceSummary]


class LiveStatus(BaseModel):
    """A device sent a new status report."""

    type: Literal["status"] = "status"
    device_id: str
    received_at: datetime
    status: StatusReport


class LivePresence(BaseModel):
    """A device's agent connected or went away."""

    type: Literal["presence"] = "presence"
    device_id: str
    online: bool
    at: datetime


class LiveDeviceAdded(BaseModel):
    type: Literal["device_added"] = "device_added"
    device: DeviceSummary


class LiveDeviceRemoved(BaseModel):
    type: Literal["device_removed"] = "device_removed"
    device_id: str


class LiveAction(ActionResponse):
    """An action was asked for, confirmed, cancelled, done or failed."""

    type: Literal["action"] = "action"
    by: str  # "owner" or the app's device id

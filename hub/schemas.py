"""Request and response models of the hub's REST API and live WebSocket.

These are what the phone app (Day 5) will read. The messages agents send are in protocol.py.
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from hub.protocol import DEVICE_ID_PATTERN, StatusReport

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

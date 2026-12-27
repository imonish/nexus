"""Request and response models of the hub's REST API and live WebSocket.

These are what the phone app (Day 5) will read. The messages agents send are in protocol.py.
"""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from hub.devices.protocol import (
    DEVICE_ID_PATTERN,
    RESERVED_DEVICE_IDS,
    AppName,
    DeviceReport,
    ProcessInfo,
)

# "laptop" runs an agent; "phone" (the Nexus app on the Android phone, Day 6) reports itself
# and is also a remote control; "app" is only a remote control (e.g. the app in a browser).
DeviceKind = Literal["laptop", "phone", "app"]
DeviceId = Annotated[str, StringConstraints(pattern=DEVICE_ID_PATTERN)]
MAX_QUESTION = 1000  # characters in one question to the assistant


class RequestBody(BaseModel):
    """What callers send. A field we do not know is refused instead of ignored, so a typo like
    "replce" is noticed, and nobody can slip something past the checks (NX-904)."""

    model_config = ConfigDict(extra="forbid")


class ErrorResponse(BaseModel):
    """The body of every error the hub returns on purpose (4xx and 500)."""

    detail: str = Field(examples=["No device called 'yoga'"])


class RegisterRequest(RequestBody):
    device_id: DeviceId = Field(examples=["yoga"])
    kind: DeviceKind = "laptop"
    # true gives an already paired device a new token; its old token stops working.
    replace: bool = False

    @field_validator("device_id")
    @classmethod
    def _not_reserved(cls, value: str) -> str:
        if value in RESERVED_DEVICE_IDS:
            raise ValueError(f"{value!r} is reserved, choose another name")
        return value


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
    status: DeviceReport | None = None  # a laptop's StatusReport or a phone's PhoneReport


class LatestStatus(BaseModel):
    device_id: str
    received_at: datetime
    status: DeviceReport


class Me(BaseModel):
    """Who the hub thinks the caller is. The phone app uses it to know if it is a phone."""

    name: str  # "owner" or the device id
    kind: Literal["owner", "laptop", "phone", "app"]


class ReportAccepted(BaseModel):
    received_at: datetime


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

    id: int  # the newest has the highest; ask for older ones with `before`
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


class KillProcessRequest(RequestBody):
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


class OpenAppRequest(RequestBody):
    """Open an app from the laptop's AGENT_APPS list. Not risky: it runs at once."""

    action: Literal["open_app"]
    app: AppName = Field(examples=["notepad"])


class RunSceneRequest(RequestBody):
    """Run a scene from SCENES, e.g. "home" (NX-901). It only opens allowed apps and plays or
    pauses music, so it runs at once. `done` means every step worked."""

    action: Literal["run_scene"]
    scene: AppName = Field(examples=["home"])


class SceneInfo(BaseModel):
    scene: str = Field(examples=["home"])
    steps: list[str] = Field(examples=[["Open vscode", "Open chrome", "Play music"]])


class RingPhoneRequest(RequestBody):
    """Make a phone play a loud alarm and vibrate (NX-603). Phones only; runs at once."""

    action: Literal["ring_phone"]
    seconds: int = Field(default=30, ge=5, le=120)


ActionRequest = Annotated[
    KillProcessRequest | OpenAppRequest | RunSceneRequest | RingPhoneRequest,
    Field(discriminator="action"),
]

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


# ---- the assistant (Day 7) -----------------------------------------------------------


Question = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUESTION)
]


class AssistantRequest(RequestBody):
    text: Question = Field(examples=["How is my Legion doing?"])


class ToolCallEntry(BaseModel):
    """One tool the brain used, so the app can show how it found the answer."""

    tool: str = Field(examples=["get_status"])
    args: dict[str, Any] = Field(default_factory=dict)
    result_summary: str


class AssistantReply(BaseModel):
    reply: str
    tool_calls: list[ToolCallEntry] = Field(default_factory=list)
    # A risky action the assistant proposes. It runs only after POST /actions/{id}/confirm.
    pending_action: ActionResponse | None = None
    # Only for spoken questions (Day 8): what the hub heard, and the spoken answer.
    transcript: str | None = None
    audio_url: str | None = None
    # How long each step took, e.g. {"brain": 640}. For the latency report (NX-804).
    timings_ms: dict[str, int] = Field(default_factory=dict)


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
    status: DeviceReport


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

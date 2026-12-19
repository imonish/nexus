"""The messages agents send to the hub, shared by both sides.

Agents build these Pydantic models and send them as JSON; the hub parses the JSON back
into the same models. Because both sides import this one file, a field cannot be renamed
on one side only. The Android agent (TypeScript, Sprint 2) will mirror these fields.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

# HTTP header in which an agent says which device it is; its pairing token proves it.
DEVICE_HEADER = "X-Nexus-Device"
# Device ids: lowercase letters, digits and dashes, e.g. "legion", "yoga", "phone".
DEVICE_ID_PATTERN = r"^[a-z0-9][a-z0-9-]{0,31}$"


class BatteryStatus(BaseModel):
    percent: float = Field(ge=0, le=100)
    # On mains power. psutil cannot tell "charging" apart from "plugged in and full".
    plugged_in: bool
    minutes_left: int | None = None  # None when plugged in, or when Windows does not know


class SystemStatus(BaseModel):
    hostname: str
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
    name: str
    cpu_percent: float = Field(ge=0)  # share of the whole CPU, like Task Manager shows
    memory_mb: float = Field(ge=0)  # working set: the RAM the process is using now


class StatusReport(BaseModel):
    """What an agent sends to the hub every few seconds."""

    type: Literal["status"] = "status"
    collected_at: datetime  # the agent's clock, in UTC
    system: SystemStatus
    process_count: int = Field(ge=0)  # every running process
    top_processes: list[ProcessInfo]  # only the busiest few, highest CPU first

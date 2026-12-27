"""Agent settings, loaded once from environment variables and `.env`.

Every key starts with AGENT_, so the hub and the agent can share one .env file on
the Legion. On the Yoga, the .env file holds only the AGENT_ keys.
"""

import re
import socket
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from hub.devices.protocol import APP_NAME_PATTERN, DEVICE_ID_PATTERN

REPO_ROOT = Path(__file__).resolve().parents[2]

LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


def parse_apps(value: str) -> dict[str, str]:
    """'notepad=notepad.exe;calculator=calc.exe' -> {'notepad': 'notepad.exe', ...}"""
    apps: dict[str, str] = {}
    for entry in value.split(";"):
        if not entry.strip():
            continue
        name, separator, target = entry.partition("=")
        name, target = name.strip().lower(), target.strip()
        if not separator or not target:
            raise ValueError(f"{entry.strip()!r} must look like name=program")
        if not re.fullmatch(APP_NAME_PATTERN, name):
            raise ValueError(f"app name {name!r}: use lowercase letters, digits or dashes")
        apps[name] = target
    return apps


def default_device_id() -> str:
    """This computer's name as a device id, e.g. NOVA becomes nova."""
    name = re.sub(r"[^a-z0-9-]+", "-", socket.gethostname().lower()).strip("-")
    return name[:32] or "laptop"


class AgentSettings(BaseSettings):
    """Typed settings. Env var names are AGENT_ plus the field name in upper case."""

    model_config = SettingsConfigDict(
        env_prefix="AGENT_",
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,  # AGENT_DEVICE_ID= (empty) means "use the default"
        extra="ignore",
    )

    hub_url: str = "ws://127.0.0.1:8000/ws/agent"
    device_id: str = Field(default_factory=default_device_id, pattern=DEVICE_ID_PATTERN)
    token: SecretStr = SecretStr("")  # made on the hub by scripts/devices/pair_device.py
    interval_seconds: float = Field(default=5.0, gt=0)
    top_processes: int = Field(default=15, ge=1, le=100)
    # When the hub is offline: retry after about this long, doubling up to the maximum.
    reconnect_min_seconds: float = Field(default=1.0, gt=0)
    reconnect_max_seconds: float = Field(default=30.0, gt=0)
    log_level: LogLevel = "INFO"
    # Day 4: the only apps the hub may open here, as name=program pairs split by ";".
    # The hub sends just the name, e.g. "notepad"; the program can be an .exe on the
    # PATH, a full path, or a URI such as ms-settings:.
    apps: str = "notepad=notepad.exe;calculator=calc.exe"

    @property
    def app_targets(self) -> dict[str, str]:
        return parse_apps(self.apps)

    @field_validator("apps")
    @classmethod
    def _valid_apps(cls, value: str) -> str:
        parse_apps(value)
        return value

    @field_validator("hub_url")
    @classmethod
    def _websocket_url(cls, value: str) -> str:
        if not value.startswith(("ws://", "wss://")):
            raise ValueError("must start with ws:// or wss://, e.g. ws://legion:8000/ws/agent")
        return value

    @field_validator("device_id", mode="before")
    @classmethod
    def _lowercase(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value

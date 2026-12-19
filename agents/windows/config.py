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

from hub.protocol import DEVICE_ID_PATTERN

REPO_ROOT = Path(__file__).resolve().parents[2]

LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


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
    token: SecretStr = SecretStr("")  # made on the hub by scripts/pair_device.py
    interval_seconds: float = Field(default=5.0, gt=0)
    top_processes: int = Field(default=15, ge=1, le=100)
    # When the hub is offline: retry after about this long, doubling up to the maximum.
    reconnect_min_seconds: float = Field(default=1.0, gt=0)
    reconnect_max_seconds: float = Field(default=30.0, gt=0)
    log_level: LogLevel = "INFO"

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

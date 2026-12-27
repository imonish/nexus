"""Settings of the wake word listener. Every key starts with WAKE_ (see .env.example)."""

from pathlib import Path

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from hub.devices.protocol import DEVICE_ID_PATTERN

REPO_ROOT = Path(__file__).resolve().parents[2]


class WakeSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="WAKE_",
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
    )

    hub_url: str = "http://127.0.0.1:8000"
    device_id: str = Field(default="wake", pattern=DEVICE_ID_PATTERN)
    token: SecretStr = SecretStr("")  # scripts/devices/pair_device.py wake --kind app
    word: str = "hey_jarvis"  # a stand-in until a "Hey Nexus" model is trained
    threshold: float = Field(default=0.5, gt=0, lt=1)

    @field_validator("hub_url")
    @classmethod
    def _web_address(cls, value: str) -> str:
        if not value.startswith(("http://", "https://")):
            raise ValueError("must start with http:// or https://")
        return value.rstrip("/")

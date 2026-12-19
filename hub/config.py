"""All hub settings, loaded once from environment variables and `.env`.

This is the only module that reads configuration. Everything else calls
`get_settings()`, so there is a single source of truth and tests can
override values with environment variables.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parent.parent

LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


class Settings(BaseSettings):
    """Typed settings. Env var names are the field names in upper case."""

    model_config = SettingsConfigDict(
        # Anchored to the repo root so it works whatever folder you run from.
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    hub_host: str = "0.0.0.0"
    hub_port: int = 8000
    ollama_url: str = "http://localhost:11434"
    brain_model: str = "qwen2.5:3b"
    # SecretStr hides the value in logs and error messages.
    pairing_secret: SecretStr = SecretStr("change-me")
    database_url: str = "sqlite:///./data/nexus.db"
    log_level: LogLevel = "INFO"


@lru_cache
def get_settings() -> Settings:
    """Return the settings, reading the environment only on the first call."""
    return Settings()

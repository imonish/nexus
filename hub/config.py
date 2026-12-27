"""All hub settings, loaded once from environment variables and `.env`.

This is the only module that reads configuration. Everything else calls
`get_settings()`, so there is a single source of truth and tests can
override values with environment variables.
"""

from datetime import time
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from hub.devices.scenes import Scenes, parse_scenes
from hub.security.guard import Network, parse_networks

REPO_ROOT = Path(__file__).resolve().parent.parent
# Model weights that Ollama and Hugging Face do not manage live here, outside the repo.
DEFAULT_PIPER_VOICE = Path.home() / ".cache" / "piper" / "en_US-lessac-medium.onnx"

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
    # 127.0.0.1, not localhost: on Windows, localhost tries IPv6 first and every
    # request to Ollama (IPv4 only) waited ~2 s for that to fail.
    ollama_url: str = "http://127.0.0.1:11434"
    brain_model: str = "qwen2.5:3b"
    # Load the brain when the hub starts, so the first question does not wait ~4 s for it.
    brain_preload: bool = True
    # How long the hub waits for the brain's answer. Loading the model counts too.
    brain_timeout_seconds: float = Field(default=60, gt=0)
    embed_model: str = "nomic-embed-text"
    vision_model: str = "qwen3-vl:4b-instruct"
    # Speech runs on the CPU (int8) so the GPU stays free for the LLMs.
    whisper_model: str = "small"
    whisper_device: Literal["cpu", "cuda"] = "cpu"
    whisper_compute_type: str = "int8"
    piper_voice: Path = DEFAULT_PIPER_VOICE
    # Load both speech models when the hub starts, so the first voice question is not slow.
    speech_preload: bool = True
    # SecretStr hides the value in logs and error messages.
    pairing_secret: SecretStr = SecretStr("change-me")
    database_url: str = "sqlite:///./data/nexus.db"
    # Day 11: the basket's photos, and the search index of the notes (it can be rebuilt).
    photos_folder: Path = Path("data/photos")
    notes_index: Path = Path("data/chroma")
    # Day 13: when the hub reads the day's photos, on this laptop's clock. Empty: only when asked.
    nightly_at: time | None = time(2, 0)
    # Status reports older than this are deleted. One laptop sends ~17,000 a day.
    status_retention_hours: int = Field(default=24, ge=1)
    # Day 4: a risky action (closing a process) waits this long for its confirmation.
    action_confirm_seconds: float = Field(default=60, gt=0)
    # How long the hub waits for an agent to answer a command.
    command_timeout_seconds: float = Field(default=10, gt=0)
    # Day 9: who may reach the hub at all: this laptop, and Tailscale's own addresses.
    allowed_networks: str = "127.0.0.0/8,::1,100.64.0.0/10,fd7a:115c:a1e0::/48"
    # Per address and minute. The app needs about 20, the assistant's models are slow, and
    # nobody types a wrong token twenty times a minute.
    rate_limit_per_minute: int = Field(default=300, ge=1)
    assistant_limit_per_minute: int = Field(default=30, ge=1)
    wrong_tokens_per_minute: int = Field(default=20, ge=1)
    # Scenes, as name=step,step pairs split by ";" (hub/devices/scenes.py explains the steps).
    scenes: str = "home=vscode,chrome,music"
    # Spotify, optional (hub/spotify). The client id is not a secret; the token file is.
    spotify_client_id: str = ""
    spotify_redirect_uri: str = "http://127.0.0.1:8888/callback"
    spotify_token_file: Path = Path.home() / ".nexus" / "spotify.json"
    log_level: LogLevel = "INFO"
    # Day 5: web pages allowed to call the hub from a browser, comma-separated, e.g. the
    # Expo web preview http://localhost:8081. Empty: none (the phone app does not need it).
    cors_origins: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def network_list(self) -> list[Network]:
        return parse_networks(self.allowed_networks)

    @property
    def scene_list(self) -> Scenes:
        return parse_scenes(self.scenes)

    @field_validator("allowed_networks")
    @classmethod
    def _valid_networks(cls, value: str) -> str:
        if not parse_networks(value):
            raise ValueError("name at least one network, or nobody can reach the hub")
        return value

    @field_validator("nightly_at", mode="before")
    @classmethod
    def _empty_means_never(cls, value: object) -> object:
        return None if value == "" else value

    @field_validator("scenes")
    @classmethod
    def _valid_scenes(cls, value: str) -> str:
        parse_scenes(value)
        return value

    @field_validator("piper_voice", "spotify_token_file")
    @classmethod
    def _expand_home(cls, value: Path) -> Path:
        """Allow `~` in .env paths, e.g. PIPER_VOICE=~/.cache/piper/voice.onnx."""
        return value.expanduser()


def in_repo(folder: Path) -> Path:
    """A relative folder means: inside the repo, whatever folder the hub was started from."""
    return folder if folder.is_absolute() else REPO_ROOT / folder


@lru_cache
def get_settings() -> Settings:
    """Return the settings, reading the environment only on the first call."""
    return Settings()

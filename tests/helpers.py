"""Helpers for tests that run a real hub on a throwaway SQLite file."""

import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from hub.config import Settings
from hub.devices.protocol import DEVICE_HEADER

SECRET = "s" * 40
OWNER = {"Authorization": f"Bearer {SECRET}"}


def hub_settings(folder: Path, secret: str = SECRET, **overrides: Any) -> Settings:
    return Settings(
        _env_file=None,
        pairing_secret=SecretStr(secret),
        database_url=f"sqlite:///{(folder / 'nexus.db').as_posix()}",
        **{
            # Tests never load the real models or touch the owner's Spotify.
            "brain_preload": False,
            "speech_preload": False,
            "nightly_at": None,
            "spotify_token_file": folder / "spotify.json",
            "photos_folder": folder / "photos",
            "notes_index": folder / "chroma",
            # wait_until() may ask more often than any real app.
            "rate_limit_per_minute": 100_000,
            **overrides,
        },
    )


def hub_client(app: FastAPI, **options: Any) -> TestClient:
    """A client on "this laptop": hub/security/guard.py refuses addresses it does not know."""
    return TestClient(app, client=("127.0.0.1", 50_000), **options)


def device_headers(device_id: str, token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", DEVICE_HEADER: device_id}


def pair(client: TestClient, device_id: str, kind: str = "laptop") -> dict[str, str]:
    """Pair a device through the API and return the headers it signs in with."""
    response = client.post("/devices", json={"device_id": device_id, "kind": kind}, headers=OWNER)
    assert response.status_code == 201, response.text
    return device_headers(device_id, response.json()["token"])


def wait_until(condition: Callable[[], bool], timeout: float = 3.0) -> None:
    """The hub handles WebSocket messages in another thread; give it a moment."""
    deadline = time.monotonic() + timeout
    while not condition():
        if time.monotonic() > deadline:
            raise AssertionError("timed out waiting for the hub")
        time.sleep(0.01)

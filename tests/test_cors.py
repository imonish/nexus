"""The hub lets a browser page call it only when CORS_ORIGINS names that page (Day 5)."""

from pathlib import Path

from fastapi.testclient import TestClient

from hub.main import create_app
from tests.helpers import hub_settings

PREVIEW = "http://localhost:8081"
PREFLIGHT = {
    "Origin": PREVIEW,
    "Access-Control-Request-Method": "GET",
    "Access-Control-Request-Headers": "authorization,x-nexus-device",
}


def test_no_browser_page_is_allowed_by_default(tmp_path: Path) -> None:
    with TestClient(create_app(hub_settings(tmp_path))) as client:
        response = client.options("/devices", headers=PREFLIGHT)

    assert "access-control-allow-origin" not in response.headers


def test_the_expo_web_preview_can_be_allowed(tmp_path: Path) -> None:
    settings = hub_settings(tmp_path, cors_origins=f"{PREVIEW}, http://127.0.0.1:8081")
    with TestClient(create_app(settings)) as client:
        allowed = client.options("/devices", headers=PREFLIGHT)
        other = client.options("/devices", headers={**PREFLIGHT, "Origin": "http://evil.test"})

    assert allowed.headers["access-control-allow-origin"] == PREVIEW
    assert "x-nexus-device" in allowed.headers["access-control-allow-headers"].lower()
    assert "access-control-allow-origin" not in other.headers

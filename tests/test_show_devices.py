"""Tests for scripts/show_devices.py."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from hub.config import Settings, get_settings
from hub.devices import DeviceSummary
from hub.main import create_app
from hub.protocol import StatusReport
from scripts import show_devices

SECRET = SecretStr("s" * 40)
SEEN = datetime(2026, 12, 20, 9, 0, tzinfo=UTC)


def test_describes_a_laptop_on_battery(report: StatusReport) -> None:
    device = DeviceSummary(device_id="yoga", online=True, last_seen=SEEN, status=report)

    text = show_devices.describe(device, now=SEEN + timedelta(seconds=3))

    assert text.startswith("yoga (online, last report 3 s ago)")
    assert "RAM 50% of 16 GB" in text
    assert "battery 80%, 150 min left" in text
    assert "120 processes; busiest: chrome.exe 5.0%, Code.exe 1.2%" in text


def test_device_without_a_report_yet() -> None:
    device = DeviceSummary(device_id="legion", online=True)

    assert show_devices.describe(device, now=SEEN) == "legion (online): no report yet"


def test_fetches_the_devices_from_the_hub(report: StatusReport) -> None:
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(_env_file=None, pairing_secret=SECRET)
    app.state.devices.connected("yoga")
    app.state.devices.report("yoga", report)

    [yoga] = show_devices.fetch_devices(TestClient(app), show_devices.cli_headers(SECRET))

    assert (yoga.device_id, yoga.online, yoga.status) == ("yoga", True, report)


def test_refuses_while_the_secret_is_the_example_value(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    example = Settings(
        _env_file=None, pairing_secret=SecretStr("change-me-to-a-long-random-string")
    )
    monkeypatch.setattr(show_devices, "get_settings", lambda: example)

    assert show_devices.main([]) == 1
    assert "PAIRING_SECRET" in capsys.readouterr().err

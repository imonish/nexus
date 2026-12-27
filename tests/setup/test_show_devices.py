"""Tests for scripts/devices/show_devices.py."""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from hub.config import Settings
from hub.devices.protocol import PhoneBattery, PhoneLocation, PhoneReport, StatusReport
from hub.schemas import DeviceSummary
from scripts.devices import show_devices
from tests.helpers import SECRET, pair, wait_until

SEEN = datetime(2026, 12, 20, 9, 0, tzinfo=UTC)
OWNER = show_devices.owner_headers(SecretStr(SECRET))


def test_describes_a_laptop_on_battery(report: StatusReport) -> None:
    device = DeviceSummary(device_id="yoga", online=True, last_seen=SEEN, status=report)

    text = show_devices.describe(device, now=SEEN + timedelta(seconds=3))

    assert text.startswith("yoga (online, last report 3 s ago)")
    assert "RAM 50% of 16 GB" in text
    assert "battery 80%, 150 min left" in text
    assert "120 processes; busiest: chrome.exe 5.0%, Code.exe 1.2%" in text


def test_describes_a_phone_with_its_place() -> None:
    report = PhoneReport(
        collected_at=SEEN,
        model="OnePlus CPH2449",
        battery=PhoneBattery(percent=57, state="charging"),
        location=PhoneLocation(
            latitude=12.97161, longitude=77.59463, accuracy_m=18, located_at=SEEN
        ),
    )
    device = DeviceSummary(
        device_id="oneplus", kind="phone", online=False, last_seen=SEEN, status=report
    )

    text = show_devices.describe(device, now=SEEN + timedelta(seconds=5))

    assert text == (
        "oneplus (offline, last report 5 s ago)\n"
        "  OnePlus CPH2449 | battery 57% (charging) | at 12.97161, 77.59463 (within 18 m)"
    )


def test_device_without_a_report_yet() -> None:
    device = DeviceSummary(device_id="legion", online=False)

    assert show_devices.describe(device, now=SEEN) == "legion (offline): no report yet"


def broken_hub(failure: Exception | int) -> httpx.Client:
    """A client whose hub raises `failure`, or answers with that HTTP status."""

    def answer(request: httpx.Request) -> httpx.Response:
        if isinstance(failure, Exception):
            raise failure
        return httpx.Response(failure)

    return httpx.Client(base_url="http://legion:8000", transport=httpx.MockTransport(answer))


def test_reads_every_device_from_a_real_hub(client: TestClient, report: StatusReport) -> None:
    yoga = pair(client, "yoga")
    with client.websocket_connect("/ws/agent", headers=yoga) as agent:
        agent.send_text(report.model_dump_json())
        wait_until(lambda: show_devices.fetch_devices(client, OWNER)[0].status is not None)

        [device] = show_devices.fetch_devices(client, OWNER)
        assert (device.device_id, device.online, device.status) == ("yoga", True, report)
        ok, text = show_devices.render(client, OWNER)

    assert ok
    assert text.startswith("yoga (online, last report")


def test_render_with_no_devices_says_how_to_pair_one(client: TestClient) -> None:
    ok, text = show_devices.render(client, OWNER)

    assert ok
    assert "pair_device.py" in text


def test_render_explains_a_hub_that_is_not_running() -> None:
    ok, text = show_devices.render(broken_hub(httpx.ConnectError("refused")), {})

    assert not ok
    assert text.startswith("Cannot reach the hub at http://legion:8000.")


def test_render_explains_a_refused_token() -> None:
    ok, text = show_devices.render(broken_hub(401), {})

    assert not ok
    assert "HTTP 401" in text


def test_refuses_while_the_secret_is_the_example_value(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    example = Settings(
        _env_file=None, pairing_secret=SecretStr("change-me-to-a-long-random-string")
    )
    monkeypatch.setattr(show_devices, "get_settings", lambda: example)

    assert show_devices.main([]) == 1
    assert "PAIRING_SECRET" in capsys.readouterr().err

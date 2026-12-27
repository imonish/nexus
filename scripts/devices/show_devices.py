"""Print every device the hub knows, with its latest status.

A quick look at laptops and, since Day 6, phones. Run it on the hub laptop while the hub is
running. It signs in as the owner, with PAIRING_SECRET from .env:

    .\\.venv\\Scripts\\python.exe scripts\\devices\\show_devices.py           # once
    .\\.venv\\Scripts\\python.exe scripts\\devices\\show_devices.py --watch   # every 5 s
"""

import argparse
import os
import sys
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import NoReturn

import httpx
from pydantic import SecretStr, TypeAdapter

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from hub.config import get_settings  # noqa: E402
from hub.devices.protocol import PhoneReport  # noqa: E402
from hub.schemas import DeviceSummary  # noqa: E402
from hub.security.tokens import secret_is_set  # noqa: E402

DEVICE_LIST = TypeAdapter(list[DeviceSummary])
WATCH_SECONDS = 5


def owner_headers(secret: SecretStr) -> dict[str, str]:
    """Headers that sign this script in as the owner."""
    return {"Authorization": f"Bearer {secret.get_secret_value()}"}


def fetch_devices(client: httpx.Client, headers: dict[str, str]) -> list[DeviceSummary]:
    response = client.get("/devices", headers=headers)
    response.raise_for_status()
    return DEVICE_LIST.validate_python(response.json())


def describe(device: DeviceSummary, now: datetime) -> str:
    """A few readable lines about one device."""
    state = "online" if device.online else "offline"
    if device.status is None or device.last_seen is None:
        return f"{device.device_id} ({state}): no report yet"

    seconds_ago = max(0, int((now - device.last_seen).total_seconds()))
    if isinstance(device.status, PhoneReport):
        return describe_phone(device.device_id, state, seconds_ago, device.status)
    system = device.status.system
    power = "no battery"
    if system.battery:
        power = f"battery {system.battery.percent:.0f}%, "
        if system.battery.plugged_in:
            power += "plugged in"
        elif system.battery.minutes_left is not None:
            power += f"{system.battery.minutes_left} min left"
        else:
            power += "on battery"
    busiest = ", ".join(f"{p.name} {p.cpu_percent:.1f}%" for p in device.status.top_processes[:5])
    return "\n".join(
        [
            f"{device.device_id} ({state}, last report {seconds_ago} s ago)",
            f"  CPU {system.cpu_percent:.0f}% of {system.cpu_count} cores"
            f" | RAM {system.ram_percent:.0f}% of {system.ram_total_mb / 1024:.0f} GB"
            f" | disk {system.disk_percent:.0f}% | {power}"
            f" | up {system.uptime_seconds // 3600} h",
            f"  {device.status.process_count} processes; busiest: {busiest}",
        ]
    )


def describe_phone(device_id: str, state: str, seconds_ago: int, report: PhoneReport) -> str:
    """The phone's lines (Day 6): battery and where it last was."""
    battery = (
        f"battery {report.battery.percent:.0f}% ({report.battery.state})"
        if report.battery
        else "battery unknown"
    )
    place = "location not shared"
    if report.location:
        place = f"at {report.location.latitude:.5f}, {report.location.longitude:.5f}"
        if report.location.accuracy_m is not None:
            place += f" (within {report.location.accuracy_m:.0f} m)"
    return "\n".join(
        [
            f"{device_id} ({state}, last report {seconds_ago} s ago)",
            f"  {report.model or 'phone'} | {battery} | {place}",
        ]
    )


def render(client: httpx.Client, headers: dict[str, str]) -> tuple[bool, str]:
    """The text to print: every device, or why the hub could not be read. True if it worked."""
    hub = str(client.base_url).rstrip("/")
    try:
        devices = fetch_devices(client, headers)
    except httpx.TransportError:  # not running, not reachable, or restarted mid-request
        return False, f"Cannot reach the hub at {hub}. Start it with .\\scripts\\run_hub.ps1"
    except httpx.HTTPStatusError as exc:
        return False, (
            f"The hub answered HTTP {exc.response.status_code}. "
            "Was it started with the PAIRING_SECRET in this .env?"
        )
    if not devices:
        return True, "No devices yet. Pair one with: scripts\\devices\\pair_device.py <name>"
    now = datetime.now(UTC)
    return True, "\n\n".join(describe(device, now) for device in devices)


def watch(client: httpx.Client, headers: dict[str, str]) -> NoReturn:
    """Redraw every few seconds until Ctrl+C. Keeps going while the hub is away."""
    while True:
        _, text = render(client, headers)  # read first, then clear: less flicker
        os.system("cls" if os.name == "nt" else "clear")
        stamp = datetime.now().strftime("%H:%M:%S")
        print(f"Nexus devices at {stamp}. Refreshes every {WATCH_SECONDS} s; Ctrl+C stops.")
        print(f"\n{text}", flush=True)
        time.sleep(WATCH_SECONDS)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Show every device the hub knows.")
    parser.add_argument("--url", help="the hub's address (default: http://127.0.0.1:HUB_PORT)")
    parser.add_argument("--watch", action="store_true", help="refresh every 5 s until Ctrl+C")
    args = parser.parse_args(argv)
    settings = get_settings()
    if not secret_is_set(settings.pairing_secret):
        print("PAIRING_SECRET in .env is missing or still the example value.", file=sys.stderr)
        return 1
    headers = owner_headers(settings.pairing_secret)

    url = args.url or f"http://127.0.0.1:{settings.hub_port}"
    with httpx.Client(base_url=url, timeout=5) as client:
        if args.watch:
            try:
                watch(client, headers)
            except KeyboardInterrupt:
                return 0
        ok, text = render(client, headers)
    print(text, file=sys.stdout if ok else sys.stderr)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())

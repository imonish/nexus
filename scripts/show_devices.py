"""Print every device the hub knows, with its latest status.

A quick look until the phone app exists (Day 5). Run it on the hub laptop while the hub is
running. It makes its own token from PAIRING_SECRET in .env, as the device "cli":

    .\\.venv\\Scripts\\python.exe scripts\\show_devices.py
"""

import argparse
import sys
from datetime import UTC, datetime
from pathlib import Path

import httpx
from pydantic import SecretStr, TypeAdapter

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from hub.config import get_settings  # noqa: E402
from hub.devices import DeviceSummary  # noqa: E402
from hub.protocol import DEVICE_HEADER  # noqa: E402
from hub.security import PairingSecretMissing, device_token  # noqa: E402

DEVICE_ID = "cli"
DEVICE_LIST = TypeAdapter(list[DeviceSummary])


def cli_headers(secret: SecretStr) -> dict[str, str]:
    """Headers that sign this script in. Raises PairingSecretMissing if the secret is unset."""
    return {"Authorization": f"Bearer {device_token(secret, DEVICE_ID)}", DEVICE_HEADER: DEVICE_ID}


def fetch_devices(client: httpx.Client, headers: dict[str, str]) -> list[DeviceSummary]:
    response = client.get("/devices", headers=headers)
    response.raise_for_status()
    return DEVICE_LIST.validate_python(response.json())


def describe(device: DeviceSummary, now: datetime) -> str:
    """A few readable lines about one device."""
    state = "online" if device.online else "offline"
    if device.status is None or device.last_seen is None:
        return f"{device.device_id} ({state}): no report yet"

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
    seconds_ago = max(0, int((now - device.last_seen).total_seconds()))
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Show every device the hub knows.")
    parser.add_argument("--url", help="the hub's address (default: http://127.0.0.1:HUB_PORT)")
    args = parser.parse_args(argv)
    settings = get_settings()
    url = args.url or f"http://127.0.0.1:{settings.hub_port}"

    try:
        headers = cli_headers(settings.pairing_secret)
    except PairingSecretMissing:
        print("PAIRING_SECRET in .env is missing or still the example value.", file=sys.stderr)
        return 1
    try:
        with httpx.Client(base_url=url, timeout=5) as client:
            devices = fetch_devices(client, headers)
    except httpx.ConnectError:
        print(
            f"Cannot reach the hub at {url}. Start it with .\\scripts\\run_hub.ps1", file=sys.stderr
        )
        return 1
    except httpx.HTTPStatusError as exc:
        print(
            f"The hub answered HTTP {exc.response.status_code}. "
            "Was it started with the PAIRING_SECRET in this .env?",
            file=sys.stderr,
        )
        return 1

    if not devices:
        print("No devices yet. Start an agent with .\\scripts\\run_agent.ps1")
    now = datetime.now(UTC)
    print("\n\n".join(describe(device, now) for device in devices))
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Pair a phone the easy way: show a QR code, scan it, done.

Double-click "Pair a phone.cmd" in the project folder, or run:

    .\\.venv\\Scripts\\python.exe scripts\\devices\\pair_phone.py              # the owner's phone
    .\\.venv\\Scripts\\python.exe scripts\\devices\\pair_phone.py anna-phone   # one more phone

The hub must be running, and Tailscale must be on, here and on the phone. The code works once, for
ten minutes. Pairing a name again gives that phone a new token, and the old one stops working.
"""

import argparse
import base64
import ipaddress
import os
import sys
import tempfile
import time
from pathlib import Path

import httpx
import psutil

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from hub.config import get_settings  # noqa: E402
from hub.devices.store import Store  # noqa: E402
from hub.security.joining import LIFETIME, PairCodes  # noqa: E402
from hub.security.tokens import is_valid_device_id  # noqa: E402

TAILSCALE = ipaddress.ip_network("100.64.0.0/10")


def tailscale_address() -> str | None:
    """This laptop's address in the private network. It is the same wherever the laptop is."""
    for addresses in psutil.net_if_addrs().values():
        for entry in addresses:
            try:
                if ipaddress.ip_address(entry.address) in TAILSCALE:
                    return entry.address
            except ValueError:  # a hardware address
                continue
    return None


def hub_answers(url: str) -> bool:
    try:
        return httpx.get(f"{url}/health", timeout=5).json().get("service") == "nexus-hub"
    except (httpx.HTTPError, ValueError):
        return False


def qr_png(text: str) -> bytes | None:
    """The text as a QR code picture, or None if that is not possible here."""
    try:
        import cv2  # comes with PaddleOCR (requirements-ai.txt)
    except ImportError:
        return None
    small = cv2.QRCodeEncoder.create().encode(text)
    big = cv2.resize(small, None, fx=12, fy=12, interpolation=cv2.INTER_NEAREST)
    big = cv2.copyMakeBorder(big, 48, 48, 48, 48, cv2.BORDER_CONSTANT, value=255)
    if cv2.QRCodeDetector().detectAndDecode(big)[0] != text:  # never show one that fails
        return None
    return cv2.imencode(".png", big)[1].tobytes()


def page(picture: bytes, hub: str, code: str) -> str:
    image = base64.b64encode(picture).decode()
    return f"""<!doctype html><meta charset="utf-8"><title>Pair a phone with Nexus</title>
<body style="margin:0;min-height:100vh;display:grid;place-content:center;
justify-items:center;gap:20px;text-align:center;background:#05070b;color:#f4f6fa;
font:20px/1.5 system-ui,sans-serif">
<h1 style="margin:0;font-weight:500">Scan this with the Nexus app</h1>
<img alt="QR code" src="data:image/png;base64,{image}"
 style="width:min(52vh,420px);border-radius:24px">
<p style="margin:0">Open <b>Nexus</b> on your phone and point it here. It connects by itself.<br>
Tailscale must be on, on the phone too.</p>
<p style="margin:0;color:#b9bec8">No camera? Type this in the app:
<b>{hub}</b> and <b>{code}</b><br>
It works once, for {LIFETIME.seconds // 60} minutes. Do not share it.</p>"""


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Pair a phone by scanning a QR code.")
    parser.add_argument("name", nargs="?", default="phone", help="short name, default: phone")
    name = parser.parse_args(argv).name.strip().lower()
    if not is_valid_device_id(name):
        print("The name may have 1-32 small letters, digits and dashes.", file=sys.stderr)
        return 1
    settings = get_settings()
    store = Store.from_settings(settings)
    store.create_tables()
    known = store.get_device(name)
    if known is not None and known.kind == "laptop":
        print(f"'{name}' is a laptop. Choose another name for the phone.", file=sys.stderr)
        return 1
    address = tailscale_address()
    if address is None:
        print("Tailscale is not on. Start it on this laptop, then try again.", file=sys.stderr)
        return 1
    hub = f"{address}:{settings.hub_port}"
    if not hub_answers(f"http://{hub}"):
        print("The hub is not running. Start it (scripts\\run_hub.ps1), then try again.")
        return 1

    codes = PairCodes(store.engine)
    code = codes.create(name, "phone")
    picture = qr_png(f"http://{hub}/join#{code}")
    shown: Path | None = None
    try:
        if picture:
            handle, path = tempfile.mkstemp(prefix="nexus-pair-", suffix=".html")
            os.close(handle)
            shown = Path(path)
            shown.write_text(page(picture, hub, code), encoding="utf-8")
            os.startfile(shown)
            print("A QR code opens in your browser. Scan it with the Nexus app.")
        print(f"Or type this in the app:  {hub}   {code}")
        print(f"Waiting for the phone ({LIFETIME.seconds // 60} minutes, Ctrl+C stops)...")
        until = time.monotonic() + LIFETIME.total_seconds()
        while time.monotonic() < until:
            if not codes.waits(code):
                print(f"Done: '{name}' is connected. You can close the browser page.")
                return 0
            time.sleep(1)
        print("The time is over. Run this again for a new code.")
        return 1
    except KeyboardInterrupt:
        print("Stopped.")
        return 1
    finally:
        codes.cancel(code)
        if shown:
            shown.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(main())

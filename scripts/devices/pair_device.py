"""Pair a device: record it in the hub's database and print its new token.

Run it on the hub laptop (the hub may be running or not), then copy the two lines it
prints into the .env file of that device:

    .\\.venv\\Scripts\\python.exe scripts\\devices\\pair_device.py yoga                # a laptop
    .\\.venv\\Scripts\\python.exe scripts\\devices\\pair_device.py phone --kind phone
    .\\.venv\\Scripts\\python.exe scripts\\devices\\pair_device.py phone-app --kind app
    .\\.venv\\Scripts\\python.exe scripts\\devices\\pair_device.py yoga --replace      # new token

The token is shown only once: the hub keeps just its hash. It works like a password for
that device, so keep it out of git, screenshots and chats.
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from hub.config import get_settings  # noqa: E402
from hub.devices.store import DeviceExists, Store  # noqa: E402
from hub.security.tokens import is_valid_device_id  # noqa: E402

KINDS = ("laptop", "phone", "app")


def main(argv: list[str] | None = None, store: Store | None = None) -> int:
    parser = argparse.ArgumentParser(description="Pair a device and print its token.")
    parser.add_argument("device_id", help="short device name, e.g. legion, yoga or phone")
    parser.add_argument("--kind", choices=KINDS, default="laptop", help="default: laptop")
    parser.add_argument("--replace", action="store_true", help="give a paired device a new token")
    args = parser.parse_args(argv)
    device_id = args.device_id.strip().lower()
    if not is_valid_device_id(device_id):
        print(
            f"Invalid device id {device_id!r}: use 1-32 lowercase letters, digits or dashes",
            file=sys.stderr,
        )
        return 1

    store = store or Store.from_settings(get_settings())
    store.create_tables()
    try:
        token = store.register_device(device_id, args.kind, replace=args.replace)
    except DeviceExists:
        print(
            f"'{device_id}' is already paired. Add --replace to give it a new token "
            "(its old token stops working).",
            file=sys.stderr,
        )
        return 1
    action = "device.repaired" if args.replace else "device.registered"
    store.log("owner", action, device_id, detail=f"kind {args.kind}, by pair_device.py")

    if args.kind == "app":
        print(f"# The app signs in with the header X-Nexus-Device: {device_id} and this token:")
        print(token)
    else:
        print(f"# Put these two lines in the .env file on '{device_id}':")
        print(f"AGENT_DEVICE_ID={device_id}")
        print(f"AGENT_TOKEN={token}")
    if args.replace:
        print(f"# If the agent on '{device_id}' is running, restart it.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())

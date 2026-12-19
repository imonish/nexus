"""Make the pairing token for one device, so that it can connect to the hub.

Run it on the hub (it needs PAIRING_SECRET from .env), then copy the two lines it
prints into the .env file of that device:

    .\\.venv\\Scripts\\python.exe scripts\\pair_device.py yoga

The token works like a password for that device: keep it out of git and chats.
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from hub.config import get_settings  # noqa: E402
from hub.security import PairingSecretMissing, device_token  # noqa: E402

NEW_SECRET = '.\\.venv\\Scripts\\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"'


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Make the pairing token for one device.")
    parser.add_argument("device_id", help="short device name, e.g. legion, yoga or phone")
    args = parser.parse_args(argv)
    device_id = args.device_id.strip().lower()

    try:
        token = device_token(get_settings().pairing_secret, device_id)
    except PairingSecretMissing:
        print(
            "PAIRING_SECRET in .env is missing or still the example value.\n"
            f"Make one with:  {NEW_SECRET}\n"
            "Put it in .env as PAIRING_SECRET=..., then run this again.",
            file=sys.stderr,
        )
        return 1
    except ValueError as exc:
        print(exc, file=sys.stderr)
        return 1

    print(f"# Put these two lines in the .env file on '{device_id}':")
    print(f"AGENT_DEVICE_ID={device_id}")
    print(f"AGENT_TOKEN={token}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

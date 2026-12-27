"""Make the .env file: a fresh secret, and this computer paired with its own hub.

    .\\.venv\\Scripts\\python.exe scripts\\setup\\make_env.py

Safe to run again: what is already filled in stays as it is. The secret and the token go straight
into .env and are never shown, so nobody can read them on the screen or in a chat with an AI helper.
"""

import argparse
import platform
import re
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from hub.config import REPO_ROOT, Settings  # noqa: E402
from hub.devices.store import DeviceExists, Store  # noqa: E402

UNCHANGED = ("", "change-me-to-a-long-random-string")


def read(text: str, key: str) -> str:
    """The value behind KEY=, or an empty text."""
    found = re.search(rf"^{key}=(.*)$", text, re.MULTILINE)
    return found[1].strip() if found else ""


def fill(text: str, key: str, value: str) -> str:
    """Put a value behind KEY=, on its own line, or at the end if the key is not there."""
    line = f"{key}={value}"
    pattern = re.compile(rf"^{key}=.*$", re.MULTILINE)
    if pattern.search(text):
        return pattern.sub(lambda _: line, text, count=1)
    return f"{text.rstrip()}\n{line}\n"


def device_name(computer: str) -> str:
    """A computer's name as a device id: small letters, digits and dashes, 32 at most."""
    return re.sub(r"[^a-z0-9]+", "-", computer.lower()).strip("-")[:32].strip("-") or "laptop"


def make_env(folder: Path, computer: str, store: Store | None = None) -> list[str]:
    """Fill .env in this folder. Returns what was done, in words without any secret."""
    file, done = folder / ".env", []
    if file.exists():
        text = file.read_text(encoding="utf-8")
    else:
        text = (folder / ".env.example").read_text(encoding="utf-8")
        done.append("Made .env from .env.example")
    if read(text, "PAIRING_SECRET") in UNCHANGED:
        text = fill(text, "PAIRING_SECRET", secrets.token_urlsafe(32))
        done.append("Put a new secret into .env")
    file.write_text(text, encoding="utf-8", newline="\n")

    if not read(text, "AGENT_TOKEN"):
        name = read(text, "AGENT_DEVICE_ID") or device_name(computer)
        store = store or Store.from_settings(Settings(_env_file=file))
        store.create_tables()
        try:
            token = store.register_device(name, "laptop")
        except DeviceExists:
            done.append(
                f"'{name}' is already paired, but .env has no token for it. Make a new one with: "
                f"scripts\\devices\\pair_device.py {name} --replace"
            )
            return done
        store.log("owner", "device.registered", name, detail="kind laptop, by make_env.py")
        text = fill(fill(text, "AGENT_DEVICE_ID", name), "AGENT_TOKEN", token)
        file.write_text(text, encoding="utf-8", newline="\n")
        done.append(f"Paired this computer as '{name}'")
    return done or ["Nothing to do: .env is complete"]


def main() -> int:
    argparse.ArgumentParser(description=__doc__.splitlines()[0]).parse_args()
    for line in make_env(REPO_ROOT, platform.node()):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())

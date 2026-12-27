"""Run the hub:  python -m hub   (scripts/run_hub.ps1 does the same, with more options)

Without a window, for the logon task (scripts/setup/install_hub_task.ps1) and the container:
    .\\.venv\\Scripts\\pythonw.exe -m hub --log-file logs\\hub.log
"""

import argparse
import logging
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path

import uvicorn

from hub.config import get_settings

MAX_LOG_BYTES = 1_000_000
# No agent message comes near 1 MB (the default is 16 MB).
MAX_MESSAGE_BYTES = 1024 * 1024
FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"


def log_to(path: Path) -> None:
    """Before hub.main is loaded, because it sets up the logging if nobody has."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler(path, maxBytes=MAX_LOG_BYTES, backupCount=3, encoding="utf-8")
    logging.basicConfig(level=get_settings().log_level, format=FORMAT, handlers=[handler])


def main(argv: list[str] | None = None) -> int:
    settings = get_settings()
    parser = argparse.ArgumentParser(prog="python -m hub", description="Run the Nexus hub.")
    parser.add_argument("--host", default=settings.hub_host)
    parser.add_argument("--port", type=int, default=settings.hub_port)
    parser.add_argument("--log-file", type=Path, help="write the log here instead of the window")
    args = parser.parse_args(argv)
    if args.log_file:
        log_to(args.log_file)
    uvicorn.run(
        "hub.main:app",
        host=args.host,
        port=args.port,
        # No proxy stands in front of the hub, so a header may not claim another address.
        proxy_headers=False,
        ws_max_size=MAX_MESSAGE_BYTES,
        # Uvicorn's own log setup writes to the window, and pythonw has none.
        log_config=None if args.log_file else uvicorn.config.LOGGING_CONFIG,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

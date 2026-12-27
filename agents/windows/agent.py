"""The laptop agent: report status to the hub, and reconnect when the hub goes away.

NX-203: one StatusReport every AGENT_INTERVAL_SECONDS over a WebSocket.
Day 4 (NX-401, NX-402): the connection stays open, so the hub sends commands back down
the same socket. Two tasks share it: one sends status, one answers commands.
NX-204: if the hub is offline or the connection drops, try again after about 1 s,
then 2, 4, 8 ... up to AGENT_RECONNECT_MAX_SECONDS. The retry loop is the websockets
library's own (`async for ... in connect(...)`); we only choose the waits. It gives up
on errors that retrying cannot fix, such as the hub refusing our token (HTTP 403).

Run from the repo root:  .\\scripts\\run_agent.ps1   (or: python -m agents.windows)
At logon, without a window:  scripts\\install_agent_task.ps1  (NX-405)
"""

import argparse
import asyncio
import logging
import sys
import time
from collections.abc import Callable, Generator
from functools import partial
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Protocol

from pydantic import ValidationError
from websockets.asyncio.client import ClientConnection, connect
from websockets.client import backoff
from websockets.exceptions import ConnectionClosed, InvalidStatus

from agents.windows import __version__
from agents.windows.actions import ActionRunner
from agents.windows.collector import StatusCollector
from agents.windows.config import AgentSettings
from hub.devices.protocol import (
    COMMAND_ADAPTER,
    DEVICE_HEADER,
    AgentCommand,
    CommandResult,
    StatusReport,
)

logger = logging.getLogger("nexus.agent")


class Collector(Protocol):
    def collect(self) -> StatusReport: ...


class Runner(Protocol):
    def run(self, command: AgentCommand) -> CommandResult: ...


def reconnect_delays(settings: AgentSettings) -> Callable[[], Generator[float]]:
    """Waits between connection attempts: a random part of the first, then doubling."""
    return partial(
        backoff,
        initial_delay=settings.reconnect_min_seconds,
        min_delay=settings.reconnect_min_seconds,
        max_delay=settings.reconnect_max_seconds,
        factor=2.0,
    )


async def send_status(hub: ClientConnection, collector: Collector, interval: float) -> None:
    """Send one report every `interval` seconds until the connection breaks."""
    while True:
        started = time.perf_counter()
        try:
            # Reading ~260 processes takes about 0.4 s. A worker thread keeps the
            # connection's heartbeat (ping/pong) answered in the meantime.
            report = await asyncio.to_thread(collector.collect)
        except Exception:  # one failed reading must not stop the agent
            logger.exception("Could not read the status; trying again next time")
        else:
            await hub.send(report.model_dump_json())
            logger.debug(
                "Sent status: CPU %.0f%%, RAM %.0f%%, %d processes (read and sent in %.0f ms)",
                report.system.cpu_percent,
                report.system.ram_percent,
                report.process_count,
                (time.perf_counter() - started) * 1000,
            )
        # "Every 5 s" counts from start to start: the reading time is part of the 5 s.
        await asyncio.sleep(max(0.0, interval - (time.perf_counter() - started)))


async def answer_commands(hub: ClientConnection, runner: Runner) -> None:
    """Do each command the hub sends, and send back the result, until the connection breaks."""
    while True:
        message = await hub.recv()  # raises ConnectionClosed when the hub goes away
        try:
            command = COMMAND_ADAPTER.validate_json(message)
        except ValidationError as exc:
            logger.warning("Ignored a bad command: %d problem(s)", exc.error_count())
            continue
        logger.info("Command from the hub: %s", command.action)
        # A worker thread: closing a process can take up to 5 s, and status keeps flowing.
        result = await asyncio.to_thread(runner.run, command)
        await hub.send(result.model_dump_json())


async def serve(
    hub: ClientConnection, collector: Collector, runner: Runner, interval: float
) -> None:
    """Send status and answer commands at the same time. Ends when the connection breaks."""
    async with asyncio.TaskGroup() as tasks:  # if one task fails, the other is cancelled
        tasks.create_task(send_status(hub, collector, interval))
        tasks.create_task(answer_commands(hub, runner))


async def run(settings: AgentSettings, collector: Collector, runner: Runner | None = None) -> None:
    """Connect, report and reconnect, forever. A refused token is raised, not retried."""
    runner = runner or ActionRunner(settings.app_targets)
    headers = {
        "Authorization": f"Bearer {settings.token.get_secret_value()}",
        DEVICE_HEADER: settings.device_id,
    }
    async for hub in connect(
        settings.hub_url,
        additional_headers=headers,
        user_agent_header=f"nexus-agent/{__version__}",
        reconnect_delays=reconnect_delays(settings),
    ):
        logger.info("Connected to %s as %s", settings.hub_url, settings.device_id)
        try:
            await serve(hub, collector, runner, settings.interval_seconds)
        except* ConnectionClosed as lost:
            logger.warning("Lost the hub (%s); reconnecting", lost.exceptions[0])


def hide_handshake_headers() -> None:
    """Keep the websockets library's logs at INFO or quieter.

    At DEBUG, websockets logs every handshake header, and one of them is our token.
    """
    root_level = logging.getLogger().getEffectiveLevel()
    logging.getLogger("websockets").setLevel(max(logging.INFO, root_level))


def setup_logging(level: str, log_file: Path | None) -> None:
    """Log to the console, or to a file that rolls over at 1 MB (keeping 3 old ones).

    The startup task runs the agent without a window (pythonw), so it needs the file.
    """
    handlers: list[logging.Handler] = []
    if log_file is not None:
        log_file.parent.mkdir(parents=True, exist_ok=True)
        handlers.append(
            RotatingFileHandler(log_file, maxBytes=1_000_000, backupCount=3, encoding="utf-8")
        )
    elif sys.stderr is not None:
        handlers.append(logging.StreamHandler())
    else:  # pythonw without a log file: nowhere to write
        handlers.append(logging.NullHandler())
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=handlers,
        force=True,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="The Nexus laptop agent.")
    parser.add_argument("--log-file", type=Path, help="write the log here instead of the console")
    args = parser.parse_args(argv)
    try:
        settings = AgentSettings()
    except ValidationError as exc:
        setup_logging("ERROR", args.log_file)
        logger.error("Invalid agent settings in .env or the environment:\n%s", exc)
        return 2
    setup_logging(settings.log_level, args.log_file)
    hide_handshake_headers()
    if not settings.token.get_secret_value():
        logger.error(
            "AGENT_TOKEN is not set. On the hub, run: "
            ".\\.venv\\Scripts\\python.exe scripts\\devices\\pair_device.py %s",
            settings.device_id,
        )
        return 2

    logger.info(
        "Nexus agent %s: device %s, hub %s, one report every %g s",
        __version__,
        settings.device_id,
        settings.hub_url,
        settings.interval_seconds,
    )
    try:
        apps = settings.app_targets
        logger.info("Apps the hub may open here: %s", ", ".join(sorted(apps)) or "none")
        collector = StatusCollector(settings.top_processes, apps)
        asyncio.run(run(settings, collector, ActionRunner(apps)))
    except InvalidStatus as exc:
        logger.error(
            "The hub refused this agent (HTTP %d). Check AGENT_DEVICE_ID and AGENT_TOKEN, "
            "or pair it again.",
            exc.response.status_code,
        )
        return 1
    except KeyboardInterrupt:
        logger.info("Stopped")
    return 0

"""The laptop agent: report status to the hub, and reconnect when the hub goes away.

NX-203: one StatusReport every AGENT_INTERVAL_SECONDS over a WebSocket. The connection
stays open, so on Day 4 the hub can send commands back down the same socket.
NX-204: if the hub is offline or the connection drops, try again after about 1 s,
then 2, 4, 8 ... up to AGENT_RECONNECT_MAX_SECONDS. The retry loop is the websockets
library's own (`async for ... in connect(...)`); we only choose the waits. It gives up
on errors that retrying cannot fix, such as the hub refusing our token (HTTP 403).

Run from the repo root:  .\\scripts\\run_agent.ps1   (or: python -m agents.windows)
"""

import asyncio
import logging
import sys
import time
from collections.abc import Callable, Generator
from functools import partial
from typing import Protocol

from pydantic import ValidationError
from websockets.asyncio.client import ClientConnection, connect
from websockets.client import backoff
from websockets.exceptions import ConnectionClosed, InvalidStatus

from agents.windows import __version__
from agents.windows.collector import StatusCollector
from agents.windows.config import AgentSettings
from hub.protocol import DEVICE_HEADER, StatusReport

logger = logging.getLogger("nexus.agent")


class Collector(Protocol):
    def collect(self) -> StatusReport: ...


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


async def run(settings: AgentSettings, collector: Collector) -> None:
    """Connect, report and reconnect, forever. A refused token is raised, not retried."""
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
            await send_status(hub, collector, settings.interval_seconds)
        except ConnectionClosed as exc:
            logger.warning("Lost the hub (%s); reconnecting", exc)


def hide_handshake_headers() -> None:
    """Keep the websockets library's logs at INFO or quieter.

    At DEBUG, websockets logs every handshake header, and one of them is our token.
    """
    root_level = logging.getLogger().getEffectiveLevel()
    logging.getLogger("websockets").setLevel(max(logging.INFO, root_level))


def main() -> int:
    try:
        settings = AgentSettings()
    except ValidationError as exc:
        print(f"Invalid agent settings in .env or the environment:\n{exc}", file=sys.stderr)
        return 2
    logging.basicConfig(
        level=settings.log_level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    hide_handshake_headers()
    if not settings.token.get_secret_value():
        logger.error(
            "AGENT_TOKEN is not set. On the hub, run: "
            ".\\.venv\\Scripts\\python.exe scripts\\pair_device.py %s",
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
        asyncio.run(run(settings, StatusCollector(settings.top_processes)))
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

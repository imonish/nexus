"""The WebSocket that laptop and phone agents send their status to (NX-203, NX-304).

Each report is saved in SQLite and pushed to every app watching /ws/live. Since Day 4 the
hub also sends commands down this connection, and the agent's answers come back on it.
"""

import asyncio
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status
from pydantic import ValidationError

from hub.auth import client_address, identify
from hub.database import utc_now
from hub.protocol import AGENT_MESSAGE_ADAPTER, DEVICE_HEADER, CommandResult
from hub.schemas import LivePresence, LiveStatus

logger = logging.getLogger("nexus.hub.agents")
router = APIRouter()


@router.websocket("/ws/agent")
async def agent_socket(websocket: WebSocket) -> None:
    """An agent connects here and sends a StatusReport every few seconds."""
    state = websocket.app.state
    address = client_address(websocket)
    caller = await asyncio.to_thread(identify, websocket)
    if caller is None or not caller.runs_agent:
        claimed = websocket.headers.get(DEVICE_HEADER, "")[:40] or "unknown"
        logger.warning("Refused agent %r from %s: missing or wrong token", claimed, address)
        await asyncio.to_thread(
            state.store.log, claimed, "agent.refused", result="refused", detail=f"from {address}"
        )
        # Closing before accepting answers the handshake with HTTP 403.
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    device_id = caller.name
    await websocket.accept()
    if state.presence.connected(device_id, websocket):
        state.feed.publish(LivePresence(device_id=device_id, online=True, at=utc_now()))
    state.commands.attach(device_id, websocket)
    logger.info("Agent %s connected from %s", device_id, address)
    await asyncio.to_thread(
        state.store.log, device_id, "agent.connected", device_id, detail=f"from {address}"
    )
    try:
        while True:
            message = await websocket.receive_text()
            try:
                report = AGENT_MESSAGE_ADAPTER.validate_json(message)
            except ValidationError as exc:
                logger.warning(
                    "Ignored a bad message from %s: %d problem(s)", device_id, exc.error_count()
                )
                continue
            if isinstance(report, CommandResult):
                state.commands.resolve(device_id, report)
                continue
            received_at = utc_now()
            try:
                saved = await asyncio.to_thread(
                    state.store.save_status, device_id, report, received_at
                )
            except Exception:
                # A database hiccup must not cut the agent off; the next report tries again.
                logger.exception("Could not save the status of %s", device_id)
                saved = True
            if not saved:  # the device was removed while it was connected
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
                break
            state.feed.publish(
                LiveStatus(device_id=device_id, received_at=received_at, status=report)
            )
            logger.debug(
                "Status from %s: CPU %.0f%%, RAM %.0f%%",
                device_id,
                report.system.cpu_percent,
                report.system.ram_percent,
            )
    except (WebSocketDisconnect, RuntimeError):  # RuntimeError: the hub closed it already
        pass
    finally:
        state.commands.detach(device_id, websocket)
        if state.presence.disconnected(device_id, websocket):
            state.feed.publish(LivePresence(device_id=device_id, online=False, at=utc_now()))
        logger.info("Agent %s disconnected", device_id)
        # shield: if this handler is being cancelled (the server is closing the socket),
        # the audit line is still written in the background instead of being lost.
        await asyncio.shield(
            asyncio.to_thread(state.store.log, device_id, "agent.disconnected", device_id)
        )

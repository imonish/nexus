"""Where laptop and phone agents send their status (NX-203, NX-304).

- /ws/agent: the agent keeps this WebSocket open and sends a report every few seconds. Since
  Day 4 the hub also sends commands down it, and the answers come back on it.
- POST /agent/report (Day 6, NX-604): one report over plain HTTP, for the phone's background
  task, which wakes up now and then and cannot keep a socket open.

Each report is saved in SQLite and pushed to every app watching /ws/live. A laptop may send
only a StatusReport and a phone only a PhoneReport; anything else is ignored.
"""

import asyncio
import logging
from datetime import datetime
from typing import Annotated

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from pydantic import ValidationError
from starlette.datastructures import State

from hub.database import utc_now
from hub.devices.protocol import (
    AGENT_MESSAGE_ADAPTER,
    DEVICE_HEADER,
    REPORT_TYPE_OF_KIND,
    CommandResult,
    DeviceReport,
    StatusReport,
)
from hub.schemas import LivePresence, LiveStatus, ReportAccepted
from hub.security.auth import Caller, client_address, close_when_revoked, current_caller, identify

logger = logging.getLogger("nexus.hub.agents")
router = APIRouter()


def fits_kind(kind: str, report: DeviceReport) -> bool:
    """A laptop sends StatusReports and a phone PhoneReports, nothing else."""
    expected = REPORT_TYPE_OF_KIND.get(kind)
    return expected is not None and isinstance(report, expected)


async def accept_report(
    state: State, device_id: str, report: DeviceReport, received_at: datetime
) -> bool:
    """Save a report and push it to the apps. False if the device was removed meanwhile."""
    try:
        saved = await asyncio.to_thread(state.store.save_report, device_id, report, received_at)
    except Exception:
        # A database hiccup must not cut the agent off; the next report tries again.
        logger.exception("Could not save the status of %s", device_id)
        saved = True
    if saved:
        state.feed.publish(LiveStatus(device_id=device_id, received_at=received_at, status=report))
        if isinstance(report, StatusReport):
            logger.debug(
                "Status from %s: CPU %.0f%%, RAM %.0f%%",
                device_id,
                report.system.cpu_percent,
                report.system.ram_percent,
            )
        else:
            logger.debug("Phone report from %s", device_id)
    return saved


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
    watcher = asyncio.create_task(close_when_revoked(websocket, caller))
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
            if not fits_kind(caller.kind, report):
                logger.warning(
                    "Ignored a %s report from %s %s", report.type, caller.kind, device_id
                )
                continue
            if not await accept_report(state, device_id, report, utc_now()):
                # the device was removed while it was connected
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
                break
    except (WebSocketDisconnect, RuntimeError):  # RuntimeError: the hub closed it already
        pass
    finally:
        watcher.cancel()
        state.commands.detach(device_id, websocket)
        if state.presence.disconnected(device_id, websocket):
            state.feed.publish(LivePresence(device_id=device_id, online=False, at=utc_now()))
        logger.info("Agent %s disconnected", device_id)
        # shield: if this handler is being cancelled (the server is closing the socket),
        # the audit line is still written in the background instead of being lost.
        await asyncio.shield(
            asyncio.to_thread(state.store.log, device_id, "agent.disconnected", device_id)
        )


@router.post(
    "/agent/report",
    response_model=ReportAccepted,
    responses={
        401: {"description": "Missing or wrong token"},
        403: {"description": "Not an agent"},
    },
    tags=["agents"],
)
async def post_report(
    report: DeviceReport,
    request: Request,
    caller: Annotated[Caller, Depends(current_caller)],
) -> ReportAccepted:
    """Send one report over HTTP, without the WebSocket (NX-604: the phone's background task).

    A laptop sends a StatusReport, a phone a PhoneReport. The device does not become "online":
    online means its WebSocket is open, so the hub can send it commands.
    """
    if not caller.runs_agent:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only a laptop or a phone sends reports")
    if not fits_kind(caller.kind, report):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"A {caller.kind} sends a {REPORT_TYPE_OF_KIND[caller.kind].__name__}",
        )
    received_at = utc_now()
    if not await accept_report(request.app.state, caller.name, report, received_at):
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"No device called {caller.name!r}")
    return ReportAccepted(received_at=received_at)

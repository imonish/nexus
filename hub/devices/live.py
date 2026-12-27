"""Live status for the phone app (NX-303): who is online, and the WebSocket /ws/live.

An app connects to /ws/live and first gets a snapshot of every device. After that the hub
pushes each new status report and each connect or disconnect the moment it happens, so the
app never has to ask again.
"""

import asyncio
import contextlib
import logging
from collections import defaultdict

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel

from hub.database import as_utc
from hub.devices.store import Store
from hub.schemas import DeviceSummary, LiveSnapshot
from hub.security.auth import client_address, close_when_revoked, identify

logger = logging.getLogger("nexus.hub.live")
router = APIRouter()

QUEUE_SIZE = 100  # updates waiting for one slow app; beyond this the oldest are dropped


class Presence:
    """The open agent connections of every device. A device is online while it has one."""

    def __init__(self) -> None:
        self._sockets: dict[str, set[WebSocket]] = defaultdict(set)

    def connected(self, device_id: str, websocket: WebSocket) -> bool:
        """Add a connection. True if the device was offline until now."""
        was_offline = not self._sockets[device_id]
        self._sockets[device_id].add(websocket)
        return was_offline

    def disconnected(self, device_id: str, websocket: WebSocket) -> bool:
        """Remove a connection. True if that was the device's last one."""
        sockets = self._sockets.get(device_id)
        if sockets is None:
            return False
        sockets.discard(websocket)
        if sockets:
            return False
        del self._sockets[device_id]
        return True

    def is_online(self, device_id: str) -> bool:
        return bool(self._sockets.get(device_id))

    async def disconnect(self, device_id: str) -> None:
        """Close every connection of a device, e.g. after it was removed or got a new token."""
        for websocket in list(self._sockets.get(device_id, ())):
            with contextlib.suppress(RuntimeError):  # it may be closing already
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION)


class LiveFeed:
    """Hands every update to every connected app, each through its own queue."""

    def __init__(self) -> None:
        self._queues: set[asyncio.Queue[str]] = set()

    def subscribe(self) -> asyncio.Queue[str]:
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=QUEUE_SIZE)
        self._queues.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[str]) -> None:
        self._queues.discard(queue)

    @property
    def subscribers(self) -> int:
        return len(self._queues)

    def publish(self, message: BaseModel) -> None:
        """Queue a message for every app. Never waits: a slow app loses its oldest updates."""
        text = message.model_dump_json()
        for queue in self._queues:
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(text)


def device_summaries(store: Store, presence: Presence) -> list[DeviceSummary]:
    """Every paired device with its latest status. Blocking: reads the database."""
    summaries = []
    for device in store.list_devices():
        latest = store.latest_report(device.id)
        summaries.append(
            DeviceSummary(
                device_id=device.id,
                kind=device.kind,  # checked when it was stored
                online=presence.is_online(device.id),
                created_at=as_utc(device.created_at),
                last_seen=as_utc(device.last_seen) if device.last_seen else None,
                status=latest[1] if latest else None,
            )
        )
    return summaries


async def _forward(queue: asyncio.Queue[str], websocket: WebSocket) -> None:
    while True:
        await websocket.send_text(await queue.get())


async def _until_closed(websocket: WebSocket) -> None:
    """The app sends nothing; reading tells us when it goes away."""
    while (await websocket.receive())["type"] != "websocket.disconnect":
        pass


@router.websocket("/ws/live")
async def live_socket(websocket: WebSocket) -> None:
    """The phone app connects here to watch every device live (NX-303)."""
    state = websocket.app.state
    caller = await asyncio.to_thread(identify, websocket)
    if caller is None or not caller.can_read:
        logger.warning("Refused a live connection from %s", client_address(websocket))
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    await websocket.accept()
    # Subscribe before reading the snapshot, so no update falls between the two.
    queue = state.feed.subscribe()
    logger.info("%s is watching live from %s", caller.name, client_address(websocket))
    tasks: set[asyncio.Task[None]] = set()
    try:
        devices = await asyncio.to_thread(device_summaries, state.store, state.presence)
        await websocket.send_text(LiveSnapshot(devices=devices).model_dump_json())
        tasks = {
            asyncio.create_task(_forward(queue, websocket)),
            asyncio.create_task(_until_closed(websocket)),
            asyncio.create_task(close_when_revoked(websocket, caller)),
        }
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        # First what cannot wait: if this handler is itself being cancelled (the hub stops),
        # the next `await` may never come back.
        state.feed.unsubscribe(queue)
        logger.info("%s stopped watching", caller.name)
        for task in tasks:
            task.cancel()
        if tasks:
            done, _ = await asyncio.wait(tasks)
            # Look at every error (a send to a closed socket), so asyncio does not log it later.
            for task in done:
                if not task.cancelled():
                    task.exception()

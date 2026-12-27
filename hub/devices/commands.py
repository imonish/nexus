"""Send a command to an agent and wait for its answer (Day 4).

The agent's WebSocket is already open for its status reports, so the hub sends commands
down the same connection: the laptop needs no open port of its own. Each command has a
random id; the agent's CommandResult carries that id back, which tells the hub which
waiting request the answer belongs to.
"""

import asyncio
import logging
import secrets
from collections import defaultdict

from fastapi import WebSocket, WebSocketDisconnect

from hub.devices.protocol import (
    CommandResult,
    KillProcessCommand,
    ListProcessesCommand,
    OpenAppCommand,
    RingCommand,
)

logger = logging.getLogger("nexus.hub.commands")

Command = ListProcessesCommand | KillProcessCommand | OpenAppCommand | RingCommand


class AgentOffline(Exception):
    """The device has no agent connected, or it went away before answering."""


class AgentTimeout(Exception):
    """The agent did not answer in time."""


def new_command_id() -> str:
    return secrets.token_hex(8)


class CommandBus:
    """The agent connections that can take commands, and the commands waiting for answers."""

    def __init__(self, timeout: float) -> None:
        self.timeout = timeout
        self._sockets: dict[str, list[WebSocket]] = defaultdict(list)
        self._send_locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        self._waiting: dict[str, tuple[str, asyncio.Future[CommandResult]]] = {}

    def attach(self, device_id: str, websocket: WebSocket) -> None:
        self._sockets[device_id].append(websocket)

    def detach(self, device_id: str, websocket: WebSocket) -> None:
        """Forget a connection. If it was the device's last, its waiting commands fail."""
        sockets = self._sockets.get(device_id, [])
        if websocket in sockets:
            sockets.remove(websocket)
        if sockets:
            return
        self._sockets.pop(device_id, None)
        for owner, future in list(self._waiting.values()):
            if owner == device_id and not future.done():
                future.set_exception(AgentOffline(device_id))

    def is_connected(self, device_id: str) -> bool:
        return bool(self._sockets.get(device_id))

    @property
    def waiting(self) -> int:
        return len(self._waiting)

    async def send(self, device_id: str, command: Command) -> CommandResult:
        """Send one command to the device's newest connection and wait for the answer."""
        sockets = self._sockets.get(device_id)
        if not sockets:
            raise AgentOffline(device_id)
        future: asyncio.Future[CommandResult] = asyncio.get_running_loop().create_future()
        self._waiting[command.id] = (device_id, future)
        try:
            try:
                async with self._send_locks[device_id]:  # one message at a time per device
                    await sockets[-1].send_text(command.model_dump_json())
            except (WebSocketDisconnect, RuntimeError):  # it closed while we sent
                raise AgentOffline(device_id) from None
            try:
                return await asyncio.wait_for(future, self.timeout)
            except TimeoutError:
                raise AgentTimeout(device_id) from None
        finally:
            self._waiting.pop(command.id, None)

    def resolve(self, device_id: str, result: CommandResult) -> bool:
        """Hand an agent's answer to the request waiting for it.

        False if no command with that id is waiting for this device: it timed out already,
        or a device answered a command that was sent to another device.
        """
        entry = self._waiting.get(result.id)
        if entry is None or entry[0] != device_id:
            logger.warning("Ignored an answer from %s to an unknown command", device_id)
            return False
        future = entry[1]
        if not future.done():
            future.set_result(result)
        return True

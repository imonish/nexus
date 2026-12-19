"""Live device status: the WebSocket that agents report to, and GET /devices to read it.

Day 2 keeps the latest report of each device in memory; Day 3 moves it into SQLite.
"""

import logging
from collections import Counter
from datetime import UTC, datetime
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
from pydantic import BaseModel, ValidationError
from starlette.requests import HTTPConnection

from hub.config import Settings, get_settings
from hub.protocol import DEVICE_HEADER, StatusReport
from hub.security import secret_is_set, verify_device_token

logger = logging.getLogger("nexus.hub.devices")
router = APIRouter(tags=["devices"])


class DeviceSummary(BaseModel):
    """One device in GET /devices."""

    device_id: str
    online: bool
    last_seen: datetime | None = None  # the hub's clock: when the latest report arrived
    status: StatusReport | None = None


class DeviceRegistry:
    """The latest report from every device that has connected since the hub started."""

    def __init__(self) -> None:
        self._devices: dict[str, DeviceSummary] = {}
        # Open connections per device. A restarted agent can connect again before
        # the hub notices that its old connection is gone; it is online until both close.
        self._connections: Counter[str] = Counter()

    def connected(self, device_id: str) -> None:
        self._connections[device_id] += 1
        device = self._devices.setdefault(
            device_id, DeviceSummary(device_id=device_id, online=True)
        )
        device.online = True

    def disconnected(self, device_id: str) -> None:
        self._connections[device_id] -= 1
        if self._connections[device_id] <= 0:
            del self._connections[device_id]
            self._devices[device_id].online = False

    def report(self, device_id: str, report: StatusReport) -> None:
        device = self._devices[device_id]
        device.status = report
        device.last_seen = datetime.now(UTC)

    def summaries(self) -> list[DeviceSummary]:
        return [self._devices[device_id] for device_id in sorted(self._devices)]


def client_address(connection: HTTPConnection) -> str:
    return connection.client.host if connection.client else "unknown"


def authenticate(connection: HTTPConnection, settings: Settings) -> str | None:
    """The device id if the request carries that device's pairing token, else None."""
    device_id = connection.headers.get(DEVICE_HEADER, "")
    scheme, _, token = connection.headers.get("authorization", "").partition(" ")
    if scheme.lower() == "bearer" and verify_device_token(
        settings.pairing_secret, device_id, token
    ):
        return device_id
    if not secret_is_set(settings.pairing_secret):
        logger.error("PAIRING_SECRET is not set, so no device can connect (see .env.example)")
    logger.warning(
        "Refused device %r from %s: missing or wrong pairing token",
        device_id[:40],
        client_address(connection),
    )
    return None


def require_device(request: Request, settings: Annotated[Settings, Depends(get_settings)]) -> str:
    """Dependency for REST endpoints: answers 401 unless a paired device is asking."""
    device_id = authenticate(request, settings)
    if device_id is None:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Unknown device or wrong pairing token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return device_id


@router.websocket("/ws/agent")
async def agent_socket(
    websocket: WebSocket, settings: Annotated[Settings, Depends(get_settings)]
) -> None:
    """An agent connects here and sends a StatusReport every few seconds (NX-203)."""
    device_id = authenticate(websocket, settings)
    if device_id is None:
        # Closing before accepting answers the handshake with HTTP 403.
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    await websocket.accept()
    registry: DeviceRegistry = websocket.app.state.devices
    registry.connected(device_id)
    logger.info("Agent %s connected from %s", device_id, client_address(websocket))
    try:
        while True:
            message = await websocket.receive_text()
            try:
                report = StatusReport.model_validate_json(message)
            except ValidationError as exc:
                logger.warning(
                    "Ignored a bad message from %s: %d problem(s)", device_id, exc.error_count()
                )
                continue
            registry.report(device_id, report)
            logger.debug(
                "Status from %s: CPU %.0f%%, RAM %.0f%%",
                device_id,
                report.system.cpu_percent,
                report.system.ram_percent,
            )
    except WebSocketDisconnect:
        pass
    finally:
        registry.disconnected(device_id)
        logger.info("Agent %s disconnected", device_id)


@router.get("/devices", response_model=list[DeviceSummary])
async def list_devices(
    request: Request, _device: Annotated[str, Depends(require_device)]
) -> list[DeviceSummary]:
    """Every device seen since the hub started, with its latest status."""
    registry: DeviceRegistry = request.app.state.devices
    return registry.summaries()

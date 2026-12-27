"""Who is asking: the owner, a paired device, or nobody we trust (NX-304).

Two ways to sign in, both in headers (never in the URL, which ends up in logs):

- owner:  `Authorization: Bearer <PAIRING_SECRET>` and no device header;
- device: `Authorization: Bearer <its token>` and `X-Nexus-Device: <its id>`.

What each may do:
- the owner: everything;
- an "app" device (the app in a browser): read devices, status and the live feed, and
  since Day 4 control devices (list processes, close a process, open an app, ring a phone);
- a "phone" device (the Nexus app on the Android phone, Day 6): send its own status, and
  read and control like an "app" device: one phone, one app, one token;
- a "laptop" device: only send its own status on /ws/agent.
"""

import asyncio
import contextlib
import logging
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, HTTPException, Request, WebSocket, status
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer
from starlette.requests import HTTPConnection

from hub.devices.protocol import DEVICE_HEADER
from hub.security.tokens import is_owner_key

logger = logging.getLogger("nexus.hub.auth")

OWNER = "owner"
RECHECK_SECONDS = 10.0


@dataclass(frozen=True)
class Caller:
    name: str  # "owner" or the device id
    kind: str  # "owner", "laptop", "phone" or "app"

    @property
    def is_owner(self) -> bool:
        return self.kind == OWNER

    @property
    def can_read(self) -> bool:
        return self.is_owner or self.kind in ("app", "phone")

    @property
    def can_control(self) -> bool:
        return self.is_owner or self.kind in ("app", "phone")

    @property
    def runs_agent(self) -> bool:
        return self.kind in ("laptop", "phone")


def client_address(connection: HTTPConnection) -> str:
    return connection.client.host if connection.client else "unknown"


def identify(connection: HTTPConnection) -> Caller | None:
    """The caller, or None if the headers prove nothing. Blocking: reads the database."""
    state = connection.app.state
    scheme, _, token = connection.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    device_id = connection.headers.get(DEVICE_HEADER)
    if device_id is None:
        if is_owner_key(state.settings.pairing_secret, token):
            return Caller(OWNER, OWNER)
        return None
    device = state.store.authenticate(device_id, token)
    return Caller(device.id, device.kind) if device else None


async def close_when_revoked(websocket: WebSocket, caller: Caller) -> None:
    """Runs beside an open WebSocket and closes it once its token stops working.

    A token is checked when the connection opens, and that connection can stay open for days.
    Without this, a phone that was removed (or got a new token with pair_device.py) would keep
    receiving live data until it reconnects (found in the Day 9 security review)."""
    while True:
        await asyncio.sleep(RECHECK_SECONDS)
        try:
            still = await asyncio.to_thread(identify, websocket)
        except Exception:  # a database hiccup is no reason to cut anyone off
            logger.exception("Could not check the token of %s again", caller.name)
            continue
        if still != caller:
            logger.warning("Closing a connection of %s: its token was cancelled", caller.name)
            with contextlib.suppress(RuntimeError):  # it may be closing already
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return


# These two only describe the headers for Swagger, so /docs shows an "Authorize" button.
# identify() reads the headers itself.
_bearer = HTTPBearer(
    auto_error=False, description="PAIRING_SECRET (the owner key), or a device's token"
)
_device_header = APIKeyHeader(
    name=DEVICE_HEADER,
    auto_error=False,
    description="The device's id. Leave it empty when you use PAIRING_SECRET.",
)


def current_caller(
    request: Request,
    _bearer_doc: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    _device_doc: Annotated[str | None, Depends(_device_header)],
) -> Caller:
    caller = identify(request)
    if caller is None:
        logger.warning(
            "Refused %s %s from %s: missing or wrong token",
            request.method,
            request.url.path,
            client_address(request),
        )
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Missing or wrong token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return caller


def require_reader(caller: Annotated[Caller, Depends(current_caller)]) -> Caller:
    if not caller.can_read:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This device may only send its status")
    return caller


def require_controller(caller: Annotated[Caller, Depends(current_caller)]) -> Caller:
    if not caller.can_control:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This device may only send its status")
    return caller


def require_owner(caller: Annotated[Caller, Depends(current_caller)]) -> Caller:
    if not caller.is_owner:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the owner key (PAIRING_SECRET) can do this"
        )
    return caller

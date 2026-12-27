"""REST endpoints for devices, their status and the audit log (NX-302).

Every endpoint lists its error answers, so Swagger (/docs) shows them (NX-305).
"""

import asyncio
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response, status

from hub.database import as_utc
from hub.devices.live import device_summaries
from hub.devices.protocol import DEVICE_ID_PATTERN
from hub.devices.store import DeviceExists, received_at
from hub.schemas import (
    ActionEntry,
    DeviceSummary,
    ErrorResponse,
    LatestStatus,
    LiveDeviceAdded,
    LiveDeviceRemoved,
    Me,
    RegisterRequest,
    RegisterResponse,
    StatusPoint,
)
from hub.security.auth import Caller, current_caller, require_owner, require_reader

router = APIRouter()

PathDeviceId = Annotated[
    str, Path(pattern=DEVICE_ID_PATTERN, description="e.g. legion, yoga or phone-app")
]


def errors(*codes: int) -> dict[int | str, dict[str, Any]]:
    """The `responses=` entry that documents these error codes in Swagger."""
    meaning = {
        400: "This action does not fit this kind of device",
        401: "Missing or wrong token",
        403: "Signed in, but not allowed to do this",
        404: "No such device, or no report yet",
        409: "That device is already paired",
        410: "The confirmation expired; ask again",
        413: "The recording or photo is too big",
        422: "Nothing was understood",
        429: "Too many requests from this address; wait as long as Retry-After says",
        502: "The agent (or the brain) could not do it",
        503: "The device is offline, or voice does not work on this hub",
        504: "The agent did not answer in time",
    }
    return {code: {"model": ErrorResponse, "description": meaning[code]} for code in codes}


def not_found(device_id: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"No device called {device_id!r}")


@router.get("/me", response_model=Me, responses=errors(401), tags=["devices"])
def who_am_i(caller: Annotated[Caller, Depends(current_caller)]) -> Me:
    """Who the hub thinks you are. The phone app asks this to know if it is a phone."""
    return Me(name=caller.name, kind=caller.kind)


@router.post(
    "/devices",
    status_code=status.HTTP_201_CREATED,
    response_model=RegisterResponse,
    responses=errors(401, 403, 409),
    tags=["devices"],
)
async def register_device(
    body: RegisterRequest, request: Request, owner: Annotated[Caller, Depends(require_owner)]
) -> RegisterResponse:
    """Pair a device and get its token. The token is shown only in this answer."""
    state = request.app.state
    try:
        token = await asyncio.to_thread(
            state.store.register_device, body.device_id, body.kind, body.replace
        )
    except DeviceExists:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f'{body.device_id!r} is already paired. Send "replace": true to give it a new '
            "token; its old token stops working.",
        ) from None
    if body.replace:
        await state.presence.disconnect(body.device_id)  # it signed in with the old token
    action = "device.repaired" if body.replace else "device.registered"
    await asyncio.to_thread(
        state.store.log, owner.name, action, body.device_id, detail=f"kind {body.kind}"
    )
    device = await asyncio.to_thread(state.store.get_device, body.device_id)
    state.feed.publish(
        LiveDeviceAdded(
            device=DeviceSummary(
                device_id=body.device_id,
                kind=body.kind,
                online=False,
                created_at=as_utc(device.created_at),
            )
        )
    )
    return RegisterResponse(device_id=body.device_id, kind=body.kind, token=token)


@router.get(
    "/devices", response_model=list[DeviceSummary], responses=errors(401, 403), tags=["devices"]
)
def list_devices(
    request: Request, _caller: Annotated[Caller, Depends(require_reader)]
) -> list[DeviceSummary]:
    """Every paired device, whether it is online, and its latest status."""
    return device_summaries(request.app.state.store, request.app.state.presence)


@router.get(
    "/devices/{device_id}",
    response_model=DeviceSummary,
    responses=errors(401, 403, 404),
    tags=["devices"],
)
def get_device(
    device_id: PathDeviceId,
    request: Request,
    _caller: Annotated[Caller, Depends(require_reader)],
) -> DeviceSummary:
    """One device, with its latest status."""
    for summary in device_summaries(request.app.state.store, request.app.state.presence):
        if summary.device_id == device_id:
            return summary
    raise not_found(device_id)


@router.get(
    "/devices/{device_id}/status",
    response_model=LatestStatus,
    responses=errors(401, 403, 404),
    tags=["status"],
)
def latest_status(
    device_id: PathDeviceId,
    request: Request,
    _caller: Annotated[Caller, Depends(require_reader)],
) -> LatestStatus:
    """The newest status report of one device."""
    store = request.app.state.store
    if store.get_device(device_id) is None:
        raise not_found(device_id)
    latest = store.latest_report(device_id)
    if latest is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{device_id!r} has not sent a report yet")
    return LatestStatus(device_id=device_id, received_at=latest[0], status=latest[1])


@router.get(
    "/devices/{device_id}/history",
    response_model=list[StatusPoint],
    responses=errors(401, 403, 404),
    tags=["status"],
)
def status_history(
    device_id: PathDeviceId,
    request: Request,
    _caller: Annotated[Caller, Depends(require_reader)],
    limit: Annotated[int, Query(ge=1, le=1000, description="How many reports")] = 60,
) -> list[StatusPoint]:
    """The latest reports of one laptop, newest first: the numbers for a chart.
    A phone has none here (its reports have no CPU or RAM)."""
    store = request.app.state.store
    if store.get_device(device_id) is None:
        raise not_found(device_id)
    return [
        StatusPoint(
            received_at=received_at(record),
            cpu_percent=record.cpu_percent,
            ram_percent=record.ram_percent,
            disk_percent=record.disk_percent,
            battery_percent=record.battery_percent,
            plugged_in=record.plugged_in,
        )
        for record in store.history(device_id, limit)
    ]


@router.delete(
    "/devices/{device_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=errors(401, 403, 404),
    tags=["devices"],
)
async def remove_device(
    device_id: PathDeviceId,
    request: Request,
    owner: Annotated[Caller, Depends(require_owner)],
) -> Response:
    """Unpair a device: its token stops working at once, and its history is deleted."""
    state = request.app.state
    if not await asyncio.to_thread(state.store.remove_device, device_id):
        raise not_found(device_id)
    await state.presence.disconnect(device_id)
    await asyncio.to_thread(state.store.log, owner.name, "device.removed", device_id)
    state.feed.publish(LiveDeviceRemoved(device_id=device_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/actions", response_model=list[ActionEntry], responses=errors(401, 403), tags=["audit log"]
)
def audit_log(
    request: Request,
    _caller: Annotated[Caller, Depends(require_reader)],
    limit: Annotated[int, Query(ge=1, le=500, description="How many entries")] = 50,
    before: Annotated[
        int | None, Query(ge=1, description="Only entries older than this id")
    ] = None,
    brief: Annotated[
        bool,
        Query(description="Only what was done: no connections, questions or requests for a yes"),
    ] = False,
) -> list[ActionEntry]:
    """The latest audit-log entries, newest first. Nobody can change or delete them here.

    Since Day 9 the owner's app may read them too: whoever may control the devices should be
    able to see what was done with them. A laptop may not.
    """
    return [
        ActionEntry(
            id=entry.id,
            at=as_utc(entry.at),
            actor=entry.actor,
            action=entry.action,
            device_id=entry.device_id,
            result=entry.result,
            detail=entry.detail,
        )
        for entry in request.app.state.store.actions(limit, before, brief)
    ]

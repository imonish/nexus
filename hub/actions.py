"""Task manager and remote actions (NX-401 to NX-404).

- NX-401  GET  /devices/{id}/processes        asks the agent for every running process.
- NX-402  POST /devices/{id}/actions          close a process, or open an allowed app;
          since Day 6 (NX-603) also ring a phone.
- NX-403  Risky actions (closing a process) are not run straight away. The hub answers 202
          with an action id; the same caller must confirm it within ACTION_CONFIRM_SECONDS:
          POST /actions/{action_id}/confirm  (or  .../cancel).
- NX-404  Every request, refusal, confirmation, cancellation, expiry and result goes into
          the audit log, and is pushed to apps on /ws/live.

Waiting confirmations live in memory on purpose: after a hub restart nothing old can be
confirmed by mistake.
"""

import asyncio
import logging
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response, status
from starlette.datastructures import State

from hub.api import PathDeviceId, errors, not_found
from hub.auth import Caller, require_controller, require_reader
from hub.commands import AgentOffline, AgentTimeout, Command, new_command_id
from hub.database import Device, utc_now
from hub.protocol import (
    PROTECTED_PROCESSES,
    KillProcessCommand,
    ListProcessesCommand,
    OpenAppCommand,
    ProcessInfo,
    RingCommand,
)
from hub.schemas import (
    ActionRequest,
    ActionResponse,
    ActionState,
    KillProcessRequest,
    LiveAction,
    OpenAppRequest,
    ProcessList,
    RingPhoneRequest,
)

logger = logging.getLogger("nexus.hub.actions")
router = APIRouter()

RISKY_ACTIONS = frozenset({"kill_process"})  # Day 9 adds shutdown, restart and delete
# Which kind of device each action is for: a phone has no processes, a laptop cannot ring.
KIND_OF_ACTION = {"kill_process": "laptop", "open_app": "laptop", "ring_phone": "phone"}

AnyAction = KillProcessRequest | OpenAppRequest | RingPhoneRequest

ActionId = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")]
SortKey = Literal["cpu", "memory", "name"]


@dataclass(frozen=True)
class PendingAction:
    id: str
    device_id: str
    requested_by: str
    request: AnyAction
    summary: str
    expires_at: datetime


class PendingActions:
    """Risky actions waiting for their confirmation."""

    def __init__(self, ttl: timedelta) -> None:
        self.ttl = ttl
        self._items: dict[str, PendingAction] = {}

    def add(
        self,
        device_id: str,
        requested_by: str,
        request: AnyAction,
        summary: str,
        now: datetime,
    ) -> PendingAction:
        # Random and long, so an action id cannot be guessed.
        pending = PendingAction(
            secrets.token_urlsafe(16), device_id, requested_by, request, summary, now + self.ttl
        )
        self._items[pending.id] = pending
        return pending

    def get(self, action_id: str) -> PendingAction | None:
        return self._items.get(action_id)

    def remove(self, action_id: str) -> None:
        self._items.pop(action_id, None)

    def pop_expired(self, now: datetime) -> list[PendingAction]:
        expired = [item for item in self._items.values() if item.expires_at <= now]
        for item in expired:
            del self._items[item.id]
        return expired

    def __len__(self) -> int:
        return len(self._items)


def summary_of(request: AnyAction, device_id: str) -> str:
    if isinstance(request, KillProcessRequest):
        return f"Close {request.name} (PID {request.pid}) on {device_id}"
    if isinstance(request, RingPhoneRequest):
        return f"Ring {device_id} for {request.seconds} s"
    return f"Open {request.app} on {device_id}"


def command_for(request: AnyAction) -> Command:
    if isinstance(request, KillProcessRequest):
        return KillProcessCommand(id=new_command_id(), pid=request.pid, name=request.name)
    if isinstance(request, RingPhoneRequest):
        return RingCommand(id=new_command_id(), seconds=request.seconds)
    return OpenAppCommand(id=new_command_id(), app=request.app)


def sort_processes(processes: list[ProcessInfo], key: SortKey) -> list[ProcessInfo]:
    if key == "name":
        return sorted(processes, key=lambda p: (p.name.lower(), p.pid))
    if key == "memory":
        return sorted(processes, key=lambda p: (p.memory_mb, p.cpu_percent), reverse=True)
    return sorted(processes, key=lambda p: (p.cpu_percent, p.memory_mb), reverse=True)


async def audit(
    state: State, actor: str, action: str, device_id: str, result: str, detail: str
) -> None:
    await asyncio.to_thread(state.store.log, actor, action, device_id, result, detail)


def answer(
    state: State,
    by: str,
    action_id: str,
    device_id: str,
    request: AnyAction,
    summary: str,
    action_state: ActionState,
    message: str = "",
    expires_at: datetime | None = None,
) -> ActionResponse:
    """Build the answer, and push the same news to every app watching /ws/live."""
    response = ActionResponse(
        action_id=action_id,
        device_id=device_id,
        action=request.action,
        summary=summary,
        state=action_state,
        message=message,
        expires_at=expires_at,
    )
    state.feed.publish(LiveAction(**response.model_dump(), by=by))
    return response


async def ensure_device(state: State, device_id: str) -> Device:
    device = await asyncio.to_thread(state.store.get_device, device_id)
    if device is None:
        raise not_found(device_id)
    return device


def wrong_kind(device: Device, wanted: str, what: str) -> HTTPException:
    return HTTPException(
        status.HTTP_400_BAD_REQUEST,
        f"{what} works only on a {wanted}; {device.id} is a {device.kind}",
    )


def offline(device_id: str) -> HTTPException:
    return HTTPException(
        status.HTTP_503_SERVICE_UNAVAILABLE,
        f"{device_id!r} is offline: its agent is not connected",
    )


async def expire_old(state: State) -> None:
    for item in state.pending.pop_expired(utc_now()):
        await audit(
            state, item.requested_by, "action.expired", item.device_id, "expired", item.summary
        )


async def execute(
    state: State,
    by: str,
    action_id: str,
    device_id: str,
    request: AnyAction,
    summary: str,
    confirmed: bool,
) -> ActionResponse:
    """Send the action to the agent, wait for its answer, log and report it."""
    try:
        result = await state.commands.send(device_id, command_for(request))
        ok, message = result.ok, result.message
    except AgentOffline:
        ok, message = False, f"{device_id} went offline before it answered"
    except AgentTimeout:
        ok, message = (
            False,
            f"{device_id} did not answer within {state.commands.timeout:g} s; "
            "it may still have done it, so check before trying again",
        )
    how = " (confirmed)" if confirmed else ""
    logger.info("%s by %s%s: %s", summary, by, how, message or ("done" if ok else "failed"))
    await audit(
        state,
        by,
        f"action.{request.action}",
        device_id,
        "ok" if ok else "error",
        f"{summary}{how}: {message}",
    )
    return answer(
        state, by, action_id, device_id, request, summary, "done" if ok else "failed", message
    )


async def read_processes(state: State, device_id: str) -> list[ProcessInfo]:
    """Ask the device's agent for every running process. Raises HTTPException if it can't.

    The REST API and the brain's tools (Day 7) both use this."""
    device = await ensure_device(state, device_id)
    if device.kind != "laptop":
        raise wrong_kind(device, "laptop", "The process list")
    try:
        result = await state.commands.send(device_id, ListProcessesCommand(id=new_command_id()))
    except AgentOffline:
        raise offline(device_id) from None
    except AgentTimeout:
        raise HTTPException(
            status.HTTP_504_GATEWAY_TIMEOUT,
            f"{device_id!r} did not answer within {state.commands.timeout:g} s",
        ) from None
    if not result.ok or result.processes is None:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, result.message or "The agent could not list processes"
        )
    return result.processes


async def submit_action(
    state: State, caller: Caller, device_id: str, body: AnyAction
) -> ActionResponse:
    """The one way to ask for an action: every check, the confirmation and the audit log.

    The REST API and the brain's tools (Day 7) both come through here, so the assistant can
    never do more than the app's own buttons. Raises HTTPException when it is refused.
    """
    device = await ensure_device(state, device_id)
    await expire_old(state)
    summary = summary_of(body, device_id)
    wanted = KIND_OF_ACTION[body.action]
    if device.kind != wanted:
        await audit(
            state, caller.name, "action.refused", device_id, "refused", f"{summary}: not a {wanted}"
        )
        raise wrong_kind(device, wanted, body.action)
    if isinstance(body, KillProcessRequest) and body.name.lower() in PROTECTED_PROCESSES:
        await audit(
            state, caller.name, "action.refused", device_id, "refused", f"{summary}: protected"
        )
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, f"Nexus never closes {body.name}: Windows needs it"
        )
    if not state.commands.is_connected(device_id):
        await audit(state, caller.name, "action.refused", device_id, "offline", summary)
        raise offline(device_id)

    if body.action in RISKY_ACTIONS:
        pending = state.pending.add(device_id, caller.name, body, summary, utc_now())
        await audit(state, caller.name, "action.requested", device_id, "pending", summary)
        return answer(
            state,
            caller.name,
            pending.id,
            device_id,
            body,
            summary,
            "needs_confirmation",
            f"Confirm within {state.pending.ttl.total_seconds():g} s to run it",
            pending.expires_at,
        )
    action_id = secrets.token_urlsafe(16)
    return await execute(state, caller.name, action_id, device_id, body, summary, False)


@router.get(
    "/devices/{device_id}/processes",
    response_model=ProcessList,
    responses=errors(400, 401, 403, 404, 502, 503, 504),
    tags=["task manager"],
)
async def list_processes(
    device_id: PathDeviceId,
    request: Request,
    _caller: Annotated[Caller, Depends(require_reader)],
    sort: Annotated[SortKey, Query(description="cpu and memory: highest first")] = "cpu",
    limit: Annotated[int, Query(ge=1, le=2000, description="How many processes")] = 300,
) -> ProcessList:
    """Every process running on the device now, read by its agent (NX-401)."""
    processes = sort_processes(await read_processes(request.app.state, device_id), sort)
    return ProcessList(
        device_id=device_id, process_count=len(processes), processes=processes[:limit]
    )


@router.post(
    "/devices/{device_id}/actions",
    response_model=ActionResponse,
    responses={
        202: {"model": ActionResponse, "description": "Risky: confirm it to run it"},
        **errors(400, 401, 403, 404, 503),
    },
    tags=["remote actions"],
)
async def request_action(
    device_id: PathDeviceId,
    body: ActionRequest,
    request: Request,
    response: Response,
    caller: Annotated[Caller, Depends(require_controller)],
) -> ActionResponse:
    """Ask a device to do something.

    Laptops: `open_app` runs at once (answer 200, state `done` or `failed`). `kill_process` is
    risky: the answer is 202 with state `needs_confirmation` and an `action_id`; nothing
    happens until you POST `/actions/{action_id}/confirm` before `expires_at`.
    Phones: `ring_phone` runs at once.
    """
    result = await submit_action(request.app.state, caller, device_id, body)
    if result.state == "needs_confirmation":
        response.status_code = status.HTTP_202_ACCEPTED
    return result


async def _take_pending(state: State, action_id: str, caller: Caller, verb: str) -> PendingAction:
    pending = state.pending.get(action_id)
    if pending is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "No action is waiting with this id: it was already confirmed, cancelled or "
            "expired, or it never existed",
        )
    if pending.requested_by != caller.name:
        await audit(
            state,
            caller.name,
            f"action.{verb}",
            pending.device_id,
            "refused",
            f"{pending.summary}: asked by {pending.requested_by}",
        )
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, f"Only the one who asked for this action can {verb} it"
        )
    state.pending.remove(action_id)
    return pending


@router.post(
    "/actions/{action_id}/confirm",
    response_model=ActionResponse,
    responses=errors(401, 403, 404, 410),
    tags=["remote actions"],
)
async def confirm_action(
    action_id: ActionId,
    request: Request,
    caller: Annotated[Caller, Depends(require_controller)],
) -> ActionResponse:
    """Run a risky action you asked for. The answer says whether it was done."""
    state = request.app.state
    pending = await _take_pending(state, action_id, caller, "confirm")
    if pending.expires_at <= utc_now():
        await audit(
            state, caller.name, "action.expired", pending.device_id, "expired", pending.summary
        )
        raise HTTPException(
            status.HTTP_410_GONE,
            f"This confirmation expired after {state.pending.ttl.total_seconds():g} s; ask again",
        )
    return await execute(
        state, caller.name, pending.id, pending.device_id, pending.request, pending.summary, True
    )


@router.post(
    "/actions/{action_id}/cancel",
    response_model=ActionResponse,
    responses=errors(401, 403, 404),
    tags=["remote actions"],
)
async def cancel_action(
    action_id: ActionId,
    request: Request,
    caller: Annotated[Caller, Depends(require_controller)],
) -> ActionResponse:
    """Drop a risky action you asked for, without running it."""
    state = request.app.state
    pending = await _take_pending(state, action_id, caller, "cancel")
    await audit(
        state, caller.name, "action.cancelled", pending.device_id, "cancelled", pending.summary
    )
    return answer(
        state,
        caller.name,
        pending.id,
        pending.device_id,
        pending.request,
        pending.summary,
        "cancelled",
    )

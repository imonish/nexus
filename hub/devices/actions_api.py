"""The REST routes of the task manager, remote actions and scenes.

- GET  /devices/{id}/processes        every running process (NX-401);
- POST /devices/{id}/actions          close a process, open an allowed app, run a scene, or
                                      ring a phone (NX-402, NX-603, NX-901);
- POST /actions/{action_id}/confirm   run a risky action you asked for (NX-403);
- POST /actions/{action_id}/cancel    drop it;
- GET  /scenes                        which scenes there are.

What they do is in hub/devices/actions.py.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response, status
from starlette.datastructures import State

from hub.database import utc_now
from hub.devices.actions import answer, audit, execute, read_processes, submit_action
from hub.devices.api import PathDeviceId, errors
from hub.devices.pending import PendingAction
from hub.devices.protocol import ProcessInfo
from hub.schemas import ActionRequest, ActionResponse, ProcessList, SceneInfo
from hub.security.auth import Caller, require_controller, require_reader

router = APIRouter()

ActionId = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")]
SortKey = Literal["cpu", "memory", "name"]


def sort_processes(processes: list[ProcessInfo], key: SortKey) -> list[ProcessInfo]:
    if key == "name":
        return sorted(processes, key=lambda p: (p.name.lower(), p.pid))
    if key == "memory":
        return sorted(processes, key=lambda p: (p.memory_mb, p.cpu_percent), reverse=True)
    return sorted(processes, key=lambda p: (p.cpu_percent, p.memory_mb), reverse=True)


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

    Laptops: `open_app` and `run_scene` run at once (answer 200, state `done` or `failed`; a
    scene is `done` only if every step worked). `kill_process` is risky: the answer is 202 with
    state `needs_confirmation` and an `action_id`; nothing happens until you POST
    `/actions/{action_id}/confirm` before `expires_at`.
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


@router.get(
    "/scenes", response_model=list[SceneInfo], responses=errors(401, 403), tags=["remote actions"]
)
async def list_scenes(
    request: Request, _caller: Annotated[Caller, Depends(require_reader)]
) -> list[SceneInfo]:
    """The scenes set in SCENES. Run one with the action `run_scene` on a laptop."""
    return [
        SceneInfo(scene=name, steps=[step.label for step in steps])
        for name, steps in request.app.state.scenes.items()
    ]

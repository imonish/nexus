"""Remote actions: the one way to do something on a device (NX-401 to NX-404, NX-901).

- Risky actions (closing a process) are not run straight away: the hub answers with an action
  id, and the same caller must confirm it within ACTION_CONFIRM_SECONDS (NX-403).
- Every request, refusal, confirmation, cancellation, expiry and result goes into the audit
  log, and is pushed to apps on /ws/live (NX-404).
- A scene (NX-901) is several steps in a row: open allowed apps, play or pause music.

The REST routes (hub/devices/actions_api.py) and the assistant's tools (hub/brain/devices.py) both
call submit_action(), so nobody has a shorter way around the checks.
"""

import asyncio
import logging
import secrets
from datetime import datetime

from fastapi import HTTPException, status
from starlette.datastructures import State

from hub.database import Device, utc_now
from hub.devices.api import not_found
from hub.devices.commands import AgentOffline, AgentTimeout, Command, new_command_id
from hub.devices.protocol import (
    PROTECTED_PROCESSES,
    CommandResult,
    KillProcessCommand,
    ListProcessesCommand,
    OpenAppCommand,
    ProcessInfo,
    RingCommand,
)
from hub.devices.scenes import SceneStep, in_words
from hub.schemas import (
    ActionRequest,
    ActionResponse,
    ActionState,
    KillProcessRequest,
    LiveAction,
    RingPhoneRequest,
    RunSceneRequest,
)
from hub.security.auth import Caller
from hub.spotify import SpotifyError

logger = logging.getLogger("nexus.hub.actions")

RISKY_ACTIONS = frozenset({"kill_process"})  # shutdown, restart and delete will join it
# Which kind of device each action is for: a phone has no processes, a laptop cannot ring.
KIND_OF_ACTION = {
    "kill_process": "laptop",
    "open_app": "laptop",
    "run_scene": "laptop",
    "ring_phone": "phone",
}
MUSIC_APP = "spotify"  # opened instead when the hub itself cannot start the music


def summary_of(request: ActionRequest, device_id: str) -> str:
    if isinstance(request, KillProcessRequest):
        return f"Close {request.name} (PID {request.pid}) on {device_id}"
    if isinstance(request, RingPhoneRequest):
        return f"Ring {device_id} for {request.seconds} s"
    if isinstance(request, RunSceneRequest):
        return f"Run the {request.scene} scene on {device_id}"
    return f"Open {request.app} on {device_id}"


def command_for(request: ActionRequest) -> Command:
    if isinstance(request, KillProcessRequest):
        return KillProcessCommand(id=new_command_id(), pid=request.pid, name=request.name)
    if isinstance(request, RingPhoneRequest):
        return RingCommand(id=new_command_id(), seconds=request.seconds)
    return open_command(request.app)


def open_command(app: str) -> OpenAppCommand:
    return OpenAppCommand(id=new_command_id(), app=app)


async def audit(
    state: State, actor: str, action: str, device_id: str, result: str, detail: str
) -> None:
    await asyncio.to_thread(state.store.log, actor, action, device_id, result, detail)


def answer(
    state: State,
    by: str,
    action_id: str,
    device_id: str,
    request: ActionRequest,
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


async def run_step(state: State, device_id: str, step: SceneStep) -> CommandResult:
    """One step of a scene. Raises AgentOffline or AgentTimeout like any command."""
    if step.action == "open_app":
        return await state.commands.send(device_id, open_command(step.value))
    try:
        if step.action == "pause_music":
            message = await state.spotify.pause()
        else:
            message = await state.spotify.play(step.value)
    except SpotifyError as exc:
        if step.action == "play_music":
            # Not connected, or Spotify is not open anywhere: open it, if this laptop may.
            opened = await state.commands.send(device_id, open_command(MUSIC_APP))
            if opened.ok:
                return opened
        return CommandResult(id="music", ok=False, message=str(exc))
    return CommandResult(id="music", ok=True, message=message)


async def run_scene(state: State, device_id: str, scene: str) -> CommandResult:
    """Every step, one after the other. A step that fails does not stop the others, but then
    the scene is not "done": the message says what worked and what did not."""
    opened: list[str] = []
    said: list[str] = []
    problems: list[str] = []
    for step in state.scenes[scene]:
        result = await run_step(state, device_id, step)
        if not result.ok:
            problems.append(f"{step.label}: {result.message}")
        elif step.action == "open_app":
            opened.append(step.value)
        elif result.message.startswith("Opened "):  # the music app instead of the music
            opened.append(MUSIC_APP)
            said.append("Press play there to start the music")
        else:
            said.append(result.message)
    parts = [f"Opened {in_words(opened)}"] if opened else []
    parts += said
    if problems:
        parts.append(f"Not done: {'; '.join(problems)}")
    return CommandResult(id="scene", ok=not problems, message=". ".join(parts))


async def execute(
    state: State,
    by: str,
    action_id: str,
    device_id: str,
    request: ActionRequest,
    summary: str,
    confirmed: bool,
) -> ActionResponse:
    """Send the action to the agent, wait for its answer, log and report it."""
    try:
        if isinstance(request, RunSceneRequest):
            result = await run_scene(state, device_id, request.scene)
        else:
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
    state: State, caller: Caller, device_id: str, body: ActionRequest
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
    if isinstance(body, RunSceneRequest) and body.scene not in state.scenes:
        known = ", ".join(state.scenes) or "none yet, see SCENES in .env"
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, f"No scene called {body.scene!r}. Scenes: {known}"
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

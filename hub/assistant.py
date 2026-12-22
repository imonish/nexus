"""The assistant's REST API: ask Nexus a question in words (NX-702, NX-703)."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status

from hub.api import errors
from hub.auth import Caller, require_controller
from hub.brain.ollama import BrainUnavailable
from hub.schemas import AssistantReply, AssistantRequest

router = APIRouter(prefix="/assistant", tags=["assistant"])


async def ask_brain(request: Request, caller: Caller, text: str) -> AssistantReply:
    try:
        return await request.app.state.brain.ask(request.app.state, caller, text)
    except BrainUnavailable as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from None


@router.post("/message", response_model=AssistantReply, responses=errors(401, 403, 502))
async def send_message(
    body: AssistantRequest,
    request: Request,
    caller: Annotated[Caller, Depends(require_controller)],
) -> AssistantReply:
    """Ask or tell Nexus something. It answers with the tools it used.

    Opening an app runs at once, like the app's button. Closing one comes back as
    `pending_action`: nothing happens until you confirm it.
    """
    return await ask_brain(request, caller, body.text)

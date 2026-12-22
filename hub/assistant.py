"""The assistant's REST API: ask Nexus something, typed (NX-703) or spoken (NX-801)."""

import asyncio
import logging
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response, status

from hub.api import errors
from hub.auth import Caller, require_controller, require_reader
from hub.brain.ollama import BrainUnavailable
from hub.schemas import AssistantReply, AssistantRequest
from hub.speech import SpeechError, UnreadableAudio, spoken

logger = logging.getLogger("nexus.hub.assistant")
router = APIRouter(prefix="/assistant", tags=["assistant"])

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # the app stops at 60 s, about 1 MB
MAX_QUESTION = 1000  # characters, the same as AssistantRequest

VOICE_BODY = {
    "requestBody": {
        "required": True,
        "content": {
            "audio/*": {"schema": {"type": "string", "format": "binary"}},
        },
    }
}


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


async def read_upload(request: Request) -> bytes:
    """The recording: the request's body is the sound file itself. A body parameter would make
    FastAPI read the whole upload before it checks the token; reading it here, after the check,
    means a stranger's upload is never read."""
    try:
        size = int(request.headers.get("content-length", ""))
    except ValueError:
        raise HTTPException(
            status.HTTP_411_LENGTH_REQUIRED, "Send the size of the recording"
        ) from None
    if size > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status.HTTP_413_CONTENT_TOO_LARGE, "That recording is too long. Keep it under a minute"
        )
    if size == 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The recording is empty")
    return await request.body()


@router.post(
    "/voice",
    response_model=AssistantReply,
    responses=errors(400, 401, 403, 411, 413, 422, 502, 503),
    openapi_extra=VOICE_BODY,
)
async def send_voice(
    request: Request, caller: Annotated[Caller, Depends(require_controller)]
) -> AssistantReply:
    """Ask with a recording. The answer has what the hub heard (`transcript`) and a spoken
    answer to fetch from `audio_url`. The recording is not kept."""
    speech = request.app.state.speech
    recording = await read_upload(request)
    started = time.perf_counter()
    try:
        heard = await asyncio.to_thread(speech.transcribe, recording)
    except UnreadableAudio as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from None
    except SpeechError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from None
    if not heard:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "I didn't hear any words. Please try again"
        )
    hearing_ms = round((time.perf_counter() - started) * 1000)

    reply = await ask_brain(request, caller, heard[:MAX_QUESTION])
    reply.transcript = heard
    started = time.perf_counter()
    try:
        wav = await asyncio.to_thread(speech.speak, spoken(reply.reply))
        reply.audio_url = f"/assistant/audio/{request.app.state.replies.add(caller.name, wav)}"
    except SpeechError as exc:  # the phone then reads the text with its own voice
        logger.warning("No spoken answer: %s", exc)
    reply.timings_ms = {
        "hear": hearing_ms,
        **reply.timings_ms,
        "speak": round((time.perf_counter() - started) * 1000),
    }
    logger.info("Voice from %s: %s ms", caller.name, reply.timings_ms)
    return reply


@router.get(
    "/audio/{reply_id}",
    response_class=Response,
    responses={200: {"content": {"audio/wav": {}}}, **errors(401, 403, 404)},
)
async def spoken_reply(
    reply_id: Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")],
    request: Request,
    caller: Annotated[Caller, Depends(require_reader)],
) -> Response:
    """A spoken answer, for ten minutes, only for the device that asked."""
    wav = request.app.state.replies.get(reply_id, caller.name)
    if wav is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This spoken answer is gone")
    return Response(wav, media_type="audio/wav", headers={"Cache-Control": "no-store"})

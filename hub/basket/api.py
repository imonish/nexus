"""REST endpoints of the basket and the notes (NX-1101, NX-1103, NX-1104).

Only the owner and their apps may use them: a laptop's token cannot read a diary.
"""

import asyncio
import logging
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Path,
    Query,
    Request,
    Response,
    status,
)
from fastapi.responses import FileResponse

from hub.basket.models import (
    MAX_NOTE,
    BasketItem,
    BasketPatch,
    LiveBasket,
    LiveBasketGone,
    NoteHit,
    NoteRequest,
)
from hub.basket.notes import NotesUnavailable
from hub.basket.store import photo_type
from hub.brain.api import MAX_VOICE_BYTES, VOICE_BODY, hear, read_upload
from hub.devices.api import errors
from hub.security.auth import Caller, require_controller

logger = logging.getLogger("nexus.hub.basket")
router = APIRouter(tags=["basket"])

MAX_PHOTO_BYTES = 12 * 1024 * 1024
PHOTO_BODY = {
    "requestBody": {
        "required": True,
        "content": {"image/*": {"schema": {"type": "string", "format": "binary"}}},
    }
}
Controller = Annotated[Caller, Depends(require_controller)]
ItemId = Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")]


async def announce(request: Request, item: BasketItem, caller: Caller, did: str) -> BasketItem:
    """Tell the open apps and the audit log. The log says that a note was saved, not which."""
    state = request.app.state
    state.feed.publish(LiveBasket(item=item))
    await asyncio.to_thread(state.store.log, caller.name, "basket.changed", detail=did)
    return item


@router.get("/basket", response_model=list[BasketItem], responses=errors(401, 403))
def list_basket(
    request: Request,
    _caller: Controller,
    start: Annotated[datetime, Query(description="From this moment, with its time zone")],
    end: Annotated[datetime, Query(description="Until just before this moment")],
) -> list[BasketItem]:
    """What was added between two moments, newest first. The app sends its own day's start and
    end, because only the phone knows which time zone "today" is in."""
    if start.tzinfo is None or end.tzinfo is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "start and end need a time zone")
    records = request.app.state.basket.store.between(start.astimezone(UTC), end.astimezone(UTC))
    return [BasketItem.from_record(record) for record in records]


@router.post(
    "/basket/photo",
    status_code=status.HTTP_201_CREATED,
    response_model=BasketItem,
    max_body_size=MAX_PHOTO_BYTES,
    responses=errors(400, 401, 403, 413, 429),
    openapi_extra=PHOTO_BODY,
)
async def add_photo(
    request: Request,
    caller: Controller,
    kind: Annotated[Literal["meal", "receipt"], Query(description="What the photo shows")],
) -> BasketItem:
    """Put a photo in the queue. The request's body is the JPEG, PNG or WebP file itself."""
    data = await read_upload(request)
    media_type = photo_type(data)
    if media_type is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This is not a JPEG, PNG or WebP photo")
    record = await asyncio.to_thread(
        request.app.state.basket.store.add_photo, kind, data, media_type, caller.name
    )
    return await announce(
        request, BasketItem.from_record(record), caller, f"Added a {kind} photo to the basket"
    )


async def save_note(
    request: Request, caller: Caller, text: str, later: BackgroundTasks
) -> BasketItem:
    basket = request.app.state.basket
    item = await asyncio.to_thread(basket.save_note, text, caller.name)
    later.add_task(basket.refresh_index)
    return await announce(request, item, caller, "Saved a note")


@router.post(
    "/notes",
    status_code=status.HTTP_201_CREATED,
    response_model=BasketItem,
    responses=errors(401, 403, 429),
)
async def add_note(
    body: NoteRequest, request: Request, caller: Controller, later: BackgroundTasks
) -> BasketItem:
    """Save a typed note."""
    return await save_note(request, caller, body.text, later)


@router.post(
    "/notes/voice",
    status_code=status.HTTP_201_CREATED,
    response_model=BasketItem,
    max_body_size=MAX_VOICE_BYTES,
    responses=errors(400, 401, 403, 413, 422, 429, 503),
    openapi_extra=VOICE_BODY,
)
async def add_voice_note(
    request: Request, caller: Controller, later: BackgroundTasks
) -> BasketItem:
    """Speak a diary entry (NX-1104): the hub writes it down. The recording is not kept."""
    heard = await hear(request)
    return await save_note(request, caller, heard[:MAX_NOTE], later)


@router.get("/notes/search", response_model=list[NoteHit], responses=errors(401, 403, 429, 502))
async def search_notes(
    request: Request,
    _caller: Controller,
    q: Annotated[str, Query(min_length=2, max_length=200, description="What you look for")],
) -> list[NoteHit]:
    """Find notes by meaning: "car repair" finds "service the bike"."""
    try:
        return await asyncio.to_thread(request.app.state.basket.search_notes, q)
    except NotesUnavailable as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from None


def no_such_item() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "That item is not in the basket")


@router.patch(
    "/basket/{item_id}", response_model=BasketItem, responses=errors(400, 401, 403, 404, 429)
)
async def change_item(
    item_id: ItemId,
    body: BasketPatch,
    request: Request,
    caller: Controller,
    later: BackgroundTasks,
) -> BasketItem:
    """Correct a note's text, or what the hub read in a photo."""
    basket = request.app.state.basket
    record = await asyncio.to_thread(basket.store.get, item_id)
    if record is None:
        raise no_such_item()
    if (body.text is None) == (body.result is None) or (record.kind == "note") != bool(body.text):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "A note has a text to change; a photo has a result"
        )
    changes = (
        {"text": body.text}
        if body.text
        else {"result_json": body.result.model_dump_json(), "status": "processed"}
    )
    changed = await asyncio.to_thread(lambda: basket.store.update(item_id, **changes))
    if changed is None:
        raise no_such_item()
    if body.text:
        later.add_task(basket.refresh_index)
    return await announce(
        request, BasketItem.from_record(changed), caller, f"Corrected a {record.kind}"
    )


@router.delete(
    "/basket/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=errors(401, 403, 404, 409, 429),
)
async def delete_item(
    item_id: ItemId, request: Request, caller: Controller, later: BackgroundTasks
) -> Response:
    """Delete a note or a photo, with its file and its place in the search. For good."""
    state = request.app.state
    try:
        record = await asyncio.to_thread(state.basket.store.delete, item_id)
    except OSError:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "The hub is reading this photo now. Try again in a minute"
        ) from None
    if record is None:
        raise no_such_item()
    if record.kind == "note":
        later.add_task(state.basket.refresh_index)
    state.feed.publish(LiveBasketGone(id=item_id))
    await asyncio.to_thread(
        state.store.log, caller.name, "basket.changed", detail=f"Deleted a {record.kind}"
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/basket/{item_id}/photo",
    response_class=FileResponse,
    responses={200: {"content": {"image/*": {}}}, **errors(401, 403, 404)},
)
def item_photo(item_id: ItemId, request: Request, _caller: Controller) -> FileResponse:
    store = request.app.state.basket.store
    record = store.get(item_id)
    path = store.photo_path(record) if record else None
    if path is None:
        raise no_such_item()
    return FileResponse(path, headers={"Cache-Control": "private, max-age=86400"})

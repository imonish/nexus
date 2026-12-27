"""The note tools' way into the basket, tied to one signed-in caller, with the audit log."""

import asyncio
import re

from starlette.datastructures import State

from hub.basket import NotesUnavailable
from hub.basket.models import MAX_NOTE, LiveBasket
from hub.security.auth import Caller
from mcp_servers.notes import NoteError

FEW = 3  # notes for one answer: more only confuse a 3B model
# "Save a note that ...", "Note: ...", "Remember to ...". What follows is the note.
LEAD = re.compile(
    r"^\s*(?:hey nexus,?\s+)?(?:please |can you |could you )*"
    r"(?:(?:save|add|make|take|write|create|keep)(?: down)?(?: this)?(?: an?| the| this| my)?"
    r"(?: new| quick)? (?:note|diary entry|journal entry)|note(?: down| to self)?|"
    r"write down|remember(?! (?:what|when|where|which|who|why|how|if|whether)\b)|"
    r"(?:write|add|put)(?: this)? (?:in|to) (?:my |the )?(?:notes|diary|journal))"
    r"(?:\s*[:,-]\s*|\s+(?:that|to|saying|about)\b\s*|\s+)",
    re.IGNORECASE,
)

QUESTION = re.compile(
    r"^\s*(?:hey nexus,?\s+)?(?:what|when|which|who|where|why|how|did|do|does|is|are|was|were|"
    r"have|has|any)\b|\?\s*$",
    re.IGNORECASE,
)


def note_tools(question: str) -> set[str]:
    """Which note tools fit. Asked "Which gift did I write down?", the 3B model once saved a
    made-up note, so a question can never write one."""
    if own_words(question):
        return {"save_note"}
    if QUESTION.search(question):
        return {"search_notes"}
    return {"save_note", "search_notes"}


def own_words(question: str) -> str:
    """The note inside "Save a note: buy milk", or "" if it does not start like one.
    A 3B model likes to improve what it copies; a diary should keep what was said."""
    match = LEAD.match(question)
    return question[match.end() :].strip() if match else ""


class HubNotes:
    """Implements NoteBackend."""

    def __init__(self, state: State, caller: Caller) -> None:
        self._state = state
        self._caller = caller

    async def save(self, text: str) -> None:
        basket, state = self._state.basket, self._state
        item = await asyncio.to_thread(basket.save_note, text[:MAX_NOTE], self._caller.name)
        state.feed.publish(LiveBasket(item=item))
        await asyncio.to_thread(
            state.store.log, self._caller.name, "basket.changed", detail="Saved a note"
        )

    async def search(self, words: str) -> list[tuple[str, str]]:
        try:
            hits = await asyncio.to_thread(self._state.basket.search_notes, words, FEW)
        except NotesUnavailable as exc:
            raise NoteError(str(exc)) from None
        return [
            (f"{hit.item.created_at.astimezone():%d %B %Y}", hit.item.text or "") for hit in hits
        ]

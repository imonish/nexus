"""Spoken answers waiting to be fetched by the phone (NX-803)."""

import re
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass

KEEP_SECONDS = 600  # long enough to press "Listen" again
MAX_SPOKEN = 220  # characters, about 14 seconds
KEEP_COUNT = 20  # one answer is about 200 KB


@dataclass(frozen=True)
class SpokenReply:
    owner: str
    wav: bytes
    expires_at: float


class SpokenReplies:
    """In memory only: a spoken answer is private, so it never touches the disk."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._items: dict[str, SpokenReply] = {}

    def add(self, owner: str, wav: bytes) -> str:
        now = self._clock()
        self._items = {k: v for k, v in self._items.items() if v.expires_at > now}
        while len(self._items) >= KEEP_COUNT:
            del self._items[next(iter(self._items))]  # the oldest
        reply_id = secrets.token_urlsafe(16)
        self._items[reply_id] = SpokenReply(owner, wav, now + KEEP_SECONDS)
        return reply_id

    def get(self, reply_id: str, owner: str) -> bytes | None:
        """The sound, but only for the device that asked the question."""
        item = self._items.get(reply_id)
        if item is None or item.owner != owner or item.expires_at <= self._clock():
            return None
        return item.wav


def spoken(text: str) -> str:
    """Take out what is good on a screen but bad in the ear: "chrome.exe (PID 24728)", and
    long answers: read aloud, a list of apps took 23 seconds. The screen shows all of it."""
    text = re.sub(r"\s*\(PID \d+\)", "", text)
    text = re.sub(r"\.exe\b", "", text, flags=re.IGNORECASE)
    text = re.sub(r"[*_`#]", "", text)
    text = " ".join(text.split())
    if len(text) <= MAX_SPOKEN:
        return text
    sentences = re.split(r"(?<=[.!?:])\s", text)
    kept = sentences[0][:MAX_SPOKEN]
    for sentence in sentences[1:]:
        if len(kept) + len(sentence) >= MAX_SPOKEN:
            break
        kept += f" {sentence}"
    return kept

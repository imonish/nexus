"""Risky actions waiting for their confirmation (NX-403).

They live in memory on purpose: after a hub restart nothing old can be confirmed by mistake.
"""

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta

from hub.schemas import ActionRequest


@dataclass(frozen=True)
class PendingAction:
    id: str
    device_id: str
    requested_by: str
    request: ActionRequest
    summary: str
    expires_at: datetime


class PendingActions:
    def __init__(self, ttl: timedelta) -> None:
        self.ttl = ttl
        self._items: dict[str, PendingAction] = {}

    def add(
        self,
        device_id: str,
        requested_by: str,
        request: ActionRequest,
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

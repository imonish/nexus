"""The basket's rows in SQLite and its photos on disk (NX-1101).

Blocking, like hub/devices/store.py.
"""

import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from sqlalchemy import Engine
from sqlmodel import Session, col, select

from hub.database import BasketRecord, utc_now

Kind = Literal["meal", "receipt", "note"]
# The first bytes of a file say what it is; a sender's Content-Type is only a claim.
PHOTO_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}


def photo_type(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


class BasketStore:
    def __init__(self, engine: Engine, photos: Path) -> None:
        self.engine = engine
        self.photos = photos

    def _session(self) -> Session:
        return Session(self.engine, expire_on_commit=False)

    def add_photo(self, kind: Kind, data: bytes, media_type: str, by: str) -> BasketRecord:
        """Save the photo and queue it as pending. We choose the file name, never the sender."""
        item_id = uuid.uuid4().hex
        name = f"{item_id}{PHOTO_TYPES[media_type]}"
        self.photos.mkdir(parents=True, exist_ok=True)
        (self.photos / name).write_bytes(data)
        return self._add(
            BasketRecord(
                id=item_id, kind=kind, status="pending", created_at=utc_now(), by=by, photo=name
            )
        )

    def add_note(self, text: str, by: str) -> BasketRecord:
        """A note needs no model, so it is done at once."""
        return self._add(
            BasketRecord(
                id=uuid.uuid4().hex,
                kind="note",
                status="processed",
                created_at=utc_now(),
                by=by,
                text=text,
            )
        )

    def _add(self, record: BasketRecord) -> BasketRecord:
        with self._session() as session:
            session.add(record)
            session.commit()
        return record

    def get(self, item_id: str) -> BasketRecord | None:
        with self._session() as session:
            return session.get(BasketRecord, item_id)

    def between(self, start: datetime, end: datetime) -> list[BasketRecord]:
        """Items added from `start` until just before `end` (both UTC), newest first."""
        with self._session() as session:
            query = (
                select(BasketRecord)
                .where(BasketRecord.created_at >= start, BasketRecord.created_at < end)
                .order_by(col(BasketRecord.created_at).desc())
            )
            return list(session.exec(query))

    def notes(self) -> list[BasketRecord]:
        with self._session() as session:
            return list(session.exec(select(BasketRecord).where(BasketRecord.kind == "note")))

    def pending_photos(self, before: datetime | None = None) -> list[BasketRecord]:
        """Photos that no model has read yet, the oldest first."""
        with self._session() as session:
            query = select(BasketRecord).where(
                BasketRecord.status == "pending", BasketRecord.kind != "note"
            )
            if before is not None:
                query = query.where(BasketRecord.created_at < before.astimezone(UTC))
            return list(session.exec(query.order_by(BasketRecord.created_at)))

    def read_photos(self, since: datetime) -> list[BasketRecord]:
        """Meals and receipts with a result, added at that moment or later."""
        with self._session() as session:
            query = select(BasketRecord).where(
                BasketRecord.status == "processed",
                BasketRecord.kind != "note",
                BasketRecord.created_at >= since.astimezone(UTC),
            )
            return list(session.exec(query))

    def finish_photo(self, item_id: str, changes: dict[str, str | None]) -> BasketRecord | None:
        """Save what a model read. None if the owner was faster and typed it in themselves."""
        record = self.get(item_id)
        if record is None or record.status != "pending":
            return None
        return self.update(item_id, **changes)

    def update(self, item_id: str, **changes: str | None) -> BasketRecord | None:
        with self._session() as session:
            record = session.get(BasketRecord, item_id)
            if record is None:
                return None
            for name, value in changes.items():
                setattr(record, name, value)
            session.add(record)
            session.commit()
            return record

    def delete(self, item_id: str) -> BasketRecord | None:
        """Remove an item for good, the photo first: if that fails (OSError, a model has the
        file open), the item stays and the owner can try again. None if it is not there."""
        with self._session() as session:
            record = session.get(BasketRecord, item_id)
            if record is None:
                return None
            if record.photo:
                (self.photos / record.photo).unlink(missing_ok=True)
            session.delete(record)
            session.commit()
            return record

    def photo_path(self, record: BasketRecord) -> Path | None:
        path = self.photos / record.photo if record.photo else None
        return path if path and path.is_file() else None

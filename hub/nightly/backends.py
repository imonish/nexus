"""What the receipt and vision MCP servers get to work with: the basket's photos.

MCP carries only text back when something fails. The batch must know more: a photo that nobody can
read is done, but when a model does not run, the photo waits for the next night. So a backend
remembers the second kind in `problem`.
"""

import asyncio
from datetime import date
from pathlib import Path

from hub.basket.store import BasketStore
from hub.database import as_utc
from hub.readers import MealReader, ReaderUnavailable, ReceiptReader
from hub.readers.model import Unreadable
from mcp_servers.receipt import Receipt, ReceiptError
from mcp_servers.vision import Meal, MealError


class StoredPhotos:
    def __init__(self, store: BasketStore) -> None:
        self.store = store
        self.problem: ReaderUnavailable | None = None

    def check(self) -> None:
        """Raise the problem, once the MCP client is closed: inside, it would come out wrapped."""
        if self.problem is not None:
            raise self.problem

    async def photo(self, item_id: str) -> tuple[Path, date]:
        """The file, and the day it was added, on this laptop's calendar."""
        record = await asyncio.to_thread(self.store.get, item_id)
        path = self.store.photo_path(record) if record else None
        if record is None or path is None:
            raise Unreadable("The photo is gone")
        return path, as_utc(record.created_at).astimezone().date()


class StoredReceipts(StoredPhotos):
    def __init__(self, store: BasketStore, reader: ReceiptReader) -> None:
        super().__init__(store)
        self.reader = reader

    async def read(self, item_id: str) -> Receipt:
        try:
            return await self.reader.read(*await self.photo(item_id))
        except Unreadable as exc:
            raise ReceiptError(str(exc)) from None
        except ReaderUnavailable as exc:
            self.problem = exc
            raise ReceiptError(str(exc)) from None


class StoredMeals(StoredPhotos):
    def __init__(self, store: BasketStore, reader: MealReader) -> None:
        super().__init__(store)
        self.reader = reader

    async def read(self, item_id: str) -> Meal:
        try:
            path, _ = await self.photo(item_id)
            return await self.reader.read(path)
        except Unreadable as exc:
            raise MealError(str(exc)) from None
        except ReaderUnavailable as exc:
            self.problem = exc
            raise MealError(str(exc)) from None

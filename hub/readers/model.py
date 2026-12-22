"""Ask an Ollama model a question and get JSON back, in the shape that we give it.

Ollama's `format` makes every answer valid JSON with the right fields. It does not make the
answer true: each reader checks what it got.
"""

import base64
import logging
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from hub.brain.ollama import KEEP_ALIVE, OPTIONS

logger = logging.getLogger("nexus.hub.readers")
Shape = TypeVar("Shape", bound=BaseModel)


class ReaderUnavailable(Exception):
    """A model cannot run now. The photo is fine: try again later."""


class Unreadable(Exception):
    """This photo does not show what we look for. Trying again would not help."""


class JsonModel:
    """One model in Ollama. `stays` is only true for the brain, which is never unloaded here."""

    def __init__(
        self,
        url: str,
        model: str,
        *,
        stays: bool = False,
        timeout: float = 180,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.model, self.stays = model, stays
        # The same context size as the brain's: with another one Ollama would load it again.
        self.options = {**OPTIONS, "num_predict": 600}
        self._client = httpx.AsyncClient(
            base_url=url, timeout=httpx.Timeout(timeout, connect=3), transport=transport
        )

    async def _chat(self, messages: list[dict[str, Any]], **more: Any) -> dict[str, Any]:
        body = {
            "model": self.model,
            "messages": messages,
            "stream": False,
            "think": False,
            "keep_alive": KEEP_ALIVE if self.stays else "5m",
            "options": self.options,
            **more,
        }
        try:
            response = await self._client.post("/api/chat", json=body)
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("%s failed: %r", self.model, exc)
            raise ReaderUnavailable(f"Ollama could not run {self.model}") from None

    async def load(self) -> None:
        await self._chat([])

    async def unload(self) -> None:
        if not self.stays:
            await self._chat([], keep_alive=0)

    async def ask(self, question: str, shape: type[Shape], photo: bytes = b"") -> Shape:
        message: dict[str, Any] = {"role": "user", "content": question}
        if photo:
            message["images"] = [base64.b64encode(photo).decode()]
        answer = await self._chat([message], format=shape.model_json_schema())
        try:
            return shape.model_validate_json((answer.get("message") or {}).get("content") or "")
        except ValidationError:  # it wrote until its limit, so the JSON has no end
            logger.warning("%s did not finish its answer", self.model)
            raise Unreadable("The model got lost in this photo") from None

    async def close(self) -> None:
        await self._client.aclose()

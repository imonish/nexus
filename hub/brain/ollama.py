"""Talk to the local LLM through Ollama's /api/chat, with tool calling."""

import contextlib
import json
import logging
import re
from typing import Any, Protocol

import httpx
from pydantic import BaseModel, Field, ValidationError

logger = logging.getLogger("nexus.hub.brain")

# -1: keep the brain loaded for good. It is the only model that may stay in VRAM.
KEEP_ALIVE = -1
OPTIONS = {
    "temperature": 0,  # the same question should pick the same tool every time
    "num_ctx": 4096,
    "num_predict": 300,  # answers are one or two sentences; this stops a runaway one
}
# Small models sometimes write the call as text instead of using the tool_calls field.
TEXT_CALL = re.compile(r"<tool_call>\s*(\{.*?\})\s*(?:</tool_call>|$)", re.DOTALL)

Message = dict[str, Any]


class BrainUnavailable(Exception):
    """Ollama is not running, the model is missing, or it took too long."""


class ToolRequest(BaseModel):
    """A tool the model wants to call."""

    name: str
    arguments: dict[str, Any] = Field(default_factory=dict)


class ModelAnswer(BaseModel):
    text: str = ""
    tools: list[ToolRequest] = Field(default_factory=list)


class ChatModel(Protocol):
    """What the brain needs from a model. Tests use a scripted one."""

    async def chat(self, messages: list[Message], tools: list[dict[str, Any]]) -> ModelAnswer: ...

    async def preload(self) -> None: ...

    async def unload(self) -> None: ...

    async def close(self) -> None: ...


def read_answer(message: dict[str, Any]) -> ModelAnswer:
    """Ollama's message -> our ModelAnswer. Broken tool calls are dropped, not guessed."""
    text = str(message.get("content") or "")
    raw = [call.get("function") for call in message.get("tool_calls") or []]
    if not raw:
        for match in TEXT_CALL.finditer(text):
            try:
                raw.append(json.loads(match.group(1)))
            except json.JSONDecodeError:
                logger.warning("The model wrote a tool call that is not JSON")
        text = TEXT_CALL.sub("", text)
    tools = []
    for item in raw:
        try:
            tools.append(ToolRequest.model_validate(item))
        except ValidationError:
            logger.warning("Ignored a broken tool call from the model")
    return ModelAnswer(text=text.strip(), tools=tools)


def ollama_client(
    url: str, timeout: float, transport: httpx.AsyncBaseTransport | None = None
) -> httpx.AsyncClient:
    """Loading the certificates for https takes 0.3 s, and plain http:// never uses them."""
    return httpx.AsyncClient(
        base_url=url,
        timeout=httpx.Timeout(timeout, connect=3),
        verify=url.startswith("https"),
        transport=transport,
    )


class OllamaChat:
    def __init__(self, url: str, model: str, timeout: float) -> None:
        self.model = model
        self._client = ollama_client(url, timeout)

    async def chat(self, messages: list[Message], tools: list[dict[str, Any]]) -> ModelAnswer:
        body = {
            "model": self.model,
            "messages": messages,
            "tools": tools,
            "stream": False,
            "think": False,  # newer models reason for seconds first; a command must be quick
            "keep_alive": KEEP_ALIVE,
            "options": OPTIONS,
        }
        try:
            response = await self._client.post("/api/chat", json=body)
            if response.status_code == 404:
                raise BrainUnavailable(f"The model {self.model} is not installed in Ollama")
            response.raise_for_status()
            return read_answer(response.json().get("message") or {})
        except httpx.TimeoutException:
            raise BrainUnavailable("The brain took too long to answer. Please try again") from None
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("Ollama failed: %r", exc)
            raise BrainUnavailable(
                "The brain is not running. Start Ollama on the hub laptop and try again"
            ) from None

    async def preload(self) -> None:
        """Load the model now. A failure is only logged: the hub works without a brain."""
        try:
            await self.chat([], [])  # no messages: Ollama only loads the model
            logger.info("Brain %s is loaded", self.model)
        except BrainUnavailable as exc:
            logger.warning("Brain not loaded: %s", exc)

    async def unload(self) -> None:
        """Free the VRAM: for the vision model at night (hub/nightly), and to compare models."""
        with contextlib.suppress(httpx.HTTPError):
            body = {"model": self.model, "messages": [], "keep_alive": 0}
            await self._client.post("/api/chat", json=body)

    async def close(self) -> None:
        await self._client.aclose()

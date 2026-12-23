"""The hub's front door (NX-903, NX-904): checked before any route, for HTTP and WebSockets.

1. Who may knock at all: this laptop and the private Tailscale network. The firewall should
   say this too, but Windows adds its own "allow python.exe from anywhere" rule when someone
   clicks Allow in a pop-up, so the hub does not rely on the firewall alone. It also means a
   token never crosses the home Wi-Fi unencrypted: Tailscale encrypts, plain HTTP does not.
2. How often: a limit per address, a smaller one for the assistant (it keeps the GPU and the
   CPU busy), and one for wrong tokens.

How big a request may be is FastAPI's own setting, max_body_size (hub/main.py).

It is plain ASGI and not a FastAPI dependency, so a new route cannot forget it.
"""

import ipaddress
import logging
import math
import time
from collections import deque
from collections.abc import Callable, Iterable

from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("nexus.hub.guard")

Network = ipaddress.IPv4Network | ipaddress.IPv6Network

WINDOW_SECONDS = 60.0
ASSISTANT_PATHS = frozenset({"/assistant/message", "/assistant/voice", "/notes/voice"})
POLICY_VIOLATION = 1008


def parse_networks(value: str) -> list[Network]:
    """'127.0.0.0/8, ::1' -> networks. Raises ValueError for anything that is not one."""
    return [ipaddress.ip_network(part.strip()) for part in value.split(",") if part.strip()]


class RateLimiter:
    """At most `limit` hits per key in any 60 seconds. In memory: a restart forgets it."""

    def __init__(self, limit: int, clock: Callable[[], float] = time.monotonic) -> None:
        self.limit = limit
        self._clock = clock
        self._hits: dict[str, deque[float]] = {}

    def wait(self, key: str) -> float:
        """Seconds until the next hit is allowed; 0 if it is allowed now."""
        hits = self._hits.get(key)
        if hits is None:
            return 0.0
        now = self._clock()
        while hits and hits[0] <= now - WINDOW_SECONDS:
            hits.popleft()
        if not hits:
            del self._hits[key]
            return 0.0
        return hits[0] + WINDOW_SECONDS - now if len(hits) >= self.limit else 0.0

    def hit(self, key: str) -> float:
        """Count one hit. Returns 0, or the seconds to wait if it is one too many."""
        seconds = self.wait(key)
        if seconds == 0.0:
            self._hits.setdefault(key, deque()).append(self._clock())
        return seconds


class Guard:
    def __init__(
        self,
        app: ASGIApp,
        networks: Iterable[Network],
        requests_per_minute: int,
        questions_per_minute: int,
        wrong_tokens_per_minute: int,
    ) -> None:
        self.app = app
        self.networks = list(networks)
        self.requests = RateLimiter(requests_per_minute)
        self.questions = RateLimiter(questions_per_minute)
        self.wrong_tokens = RateLimiter(wrong_tokens_per_minute)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):  # the start and stop of the hub
            await self.app(scope, receive, send)
            return
        address = scope["client"][0] if scope.get("client") else ""
        refusal = self._refusal(scope, address)
        if refusal:
            await refuse(refusal, scope, receive, send)
        elif scope["type"] == "http":
            await self.app(scope, receive, self._watch_answers(address, send))
        else:
            await self.app(
                scope, self._count_messages(address, receive, send), self._watch_door(address, send)
            )

    def is_allowed(self, address: str) -> bool:
        try:
            ip = ipaddress.ip_address(address)
        except ValueError:
            return False
        ip = getattr(ip, "ipv4_mapped", None) or ip
        return any(ip in network for network in self.networks)

    def _refusal(self, scope: Scope, address: str) -> JSONResponse | None:
        """Why this request goes no further, or None. Reads only the headers."""
        if not self.is_allowed(address):
            logger.warning("Refused %s: not this laptop and not on Tailscale", address or "unknown")
            return error(403, "This hub answers only inside its private Tailscale network")
        waits = [self.wrong_tokens.wait(address), self.requests.hit(address)]
        path = scope["path"].rstrip("/")
        if scope["type"] == "http" and scope["method"] == "POST" and path in ASSISTANT_PATHS:
            waits.append(self.questions.hit(address))
        if any(waits):
            seconds = math.ceil(max(waits))
            logger.warning("Refused %s for %d s: too many requests", address, seconds)
            answer = error(429, f"Too many requests. Try again in {seconds} s")
            answer.headers["Retry-After"] = str(seconds)
            return answer
        return None

    def _watch_answers(self, address: str, send: Send) -> Send:
        async def watched(message: Message) -> None:
            if message["type"] == "http.response.start" and message["status"] == 401:
                self.wrong_tokens.hit(address)
            await send(message)

        return watched

    def _watch_door(self, address: str, send: Send) -> Send:
        """A WebSocket that is closed before it was accepted had no good token."""
        accepted = False

        async def watched(message: Message) -> None:
            nonlocal accepted
            if message["type"] == "websocket.accept":
                accepted = True
            elif message["type"] == "websocket.close" and not accepted:
                self.wrong_tokens.hit(address)
            await send(message)

        return watched

    def _count_messages(self, address: str, receive: Receive, send: Send) -> Receive:
        """An open WebSocket is one request, so its messages are counted on their own."""
        messages = RateLimiter(self.requests.limit)

        async def counted() -> Message:
            message = await receive()
            if message["type"] == "websocket.receive" and messages.hit(address):
                logger.warning("Closed the connection of %s: too many messages", address)
                await send(
                    {"type": "websocket.close", "code": POLICY_VIOLATION, "reason": "Too fast"}
                )
                return {"type": "websocket.disconnect", "code": POLICY_VIOLATION}
            return message

        return counted


def error(status_code: int, detail: str) -> JSONResponse:
    return JSONResponse({"detail": detail}, status_code)


async def refuse(answer: JSONResponse, scope: Scope, receive: Receive, send: Send) -> None:
    if scope["type"] == "http":
        await answer(scope, receive, send)
        return
    await receive()  # "websocket.connect"
    await send({"type": "websocket.close", "code": POLICY_VIOLATION})  # HTTP 403 to the caller

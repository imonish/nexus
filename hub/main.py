"""FastAPI entry point for the Nexus hub.

Run with:  .\\scripts\\run_hub.ps1   (or: python -m uvicorn hub.main:app)
API docs:  http://localhost:8000/docs
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from hub import __version__
from hub.basket import Basket, OllamaEmbedder
from hub.basket.api import router as basket_router
from hub.basket.models import LiveBasket
from hub.brain.agent import Brain
from hub.brain.api import router as assistant_router
from hub.brain.ollama import OllamaChat
from hub.config import Settings, get_settings
from hub.devices.actions_api import router as actions_router
from hub.devices.agents import router as agents_router
from hub.devices.api import router as api_router
from hub.devices.commands import CommandBus
from hub.devices.live import LiveFeed, Presence
from hub.devices.live import router as live_router
from hub.devices.pending import PendingActions
from hub.devices.protocol import DEVICE_HEADER
from hub.devices.store import Store
from hub.life import LifeStore
from hub.life.api import router as life_router
from hub.nightly import Batch, keep_schedule
from hub.nightly.api import router as nightly_router
from hub.nightly.store import RunStore
from hub.readers import FoodTable, JsonModel, MealReader, OcrProcess, ReceiptReader
from hub.reports import Reports
from hub.reports.api import router as reports_router
from hub.reports.words import BrainWriter
from hub.security.guard import Guard
from hub.security.joining import router as joining_router
from hub.security.tokens import secret_is_set
from hub.speech import SpeechEngine, SpokenReplies
from hub.spotify import Spotify, TokenFile

logger = logging.getLogger("nexus.hub")

# FastAPI reads a JSON body before it checks the token, so without a limit a stranger could
# fill the hub's memory. Every JSON request is far smaller; a recording has its own limit.
MAX_BODY_BYTES = 64 * 1024

DESCRIPTION = """
The hub of Nexus: devices, their live status, remote actions and the audit log.

**Risky actions** (closing a process) are not run straight away: the answer is 202 with an
`action_id`, and nothing happens until you confirm it with `POST /actions/{action_id}/confirm`.

**The assistant** (`POST /assistant/message`) uses the same actions through its tools, so it can
only *propose* closing an app: you still confirm it.

**Sign in** with the *Authorize* button: put `PAIRING_SECRET` in **HTTPBearer** and leave
**X-Nexus-Device** empty. A device signs in with its own token and its id instead.

**Live updates:** connect a WebSocket to `/ws/live` with the same headers. Agents send their
status to `/ws/agent`. Swagger cannot show WebSockets.
"""


class HealthResponse(BaseModel):
    """Body of GET /health. Used by the phone and agents to check the hub is up."""

    status: Literal["ok"]
    service: str
    version: str


def build_batch(settings: Settings, brain: Brain, basket: Basket, feed: LiveFeed) -> Batch:
    """The nightly batch with its models. Nothing is loaded yet: that is the point of it."""
    url = settings.ollama_url
    return Batch(
        basket=basket.store,
        runs=RunStore(basket.store.engine),
        receipts=ReceiptReader(OcrProcess(), JsonModel(url, settings.brain_model, stays=True)),
        meals=MealReader(JsonModel(url, settings.vision_model), FoodTable()),
        brain=brain.model,
        changed=lambda item: feed.publish(LiveBasket(item=item)),
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the FastAPI app. A factory keeps setup in one place and easy to test."""
    settings = settings or get_settings()
    logging.basicConfig(
        level=settings.log_level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    store = Store.from_settings(settings)
    brain = Brain(
        OllamaChat(settings.ollama_url, settings.brain_model, settings.brain_timeout_seconds)
    )
    speech = SpeechEngine(settings)
    spotify = Spotify(settings.spotify_client_id, TokenFile(settings.spotify_token_file))
    feed = LiveFeed()
    embedder = OllamaEmbedder(settings.ollama_url, settings.embed_model)
    basket = Basket(store.engine, settings, embedder)
    batch = build_batch(settings, brain, basket, feed)
    life = LifeStore(store.engine)
    writer = BrainWriter(JsonModel(settings.ollama_url, settings.brain_model, stays=True))

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        await asyncio.to_thread(store.create_tables)
        logger.info("Database ready: %s", store.engine.url.render_as_string(hide_password=True))
        warm_up = []
        if settings.brain_preload:
            warm_up.append(asyncio.create_task(brain.model.preload()))
        if settings.speech_preload:
            warm_up.append(asyncio.create_task(asyncio.to_thread(speech.preload)))
        if settings.nightly_at is not None:
            warm_up.append(asyncio.create_task(keep_schedule(batch, settings.nightly_at)))
        yield
        for task in warm_up:
            task.cancel()
        await batch.close()
        await writer.brain.close()
        await brain.model.close()
        await spotify.close()
        store.engine.dispose()

    app = FastAPI(
        title="Nexus Hub",
        version=__version__,
        description=DESCRIPTION,
        lifespan=lifespan,
        max_body_size=MAX_BODY_BYTES,
    )
    if settings.cors_origin_list:
        # Only for a browser (the Expo web preview); the phone app is not a web page.
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type", DEVICE_HEADER],
        )
    # Added last, so it is the outermost layer: nothing runs before it.
    app.add_middleware(
        Guard,
        networks=settings.network_list,
        requests_per_minute=settings.rate_limit_per_minute,
        questions_per_minute=settings.assistant_limit_per_minute,
        wrong_tokens_per_minute=settings.wrong_tokens_per_minute,
    )
    app.state.settings = settings
    app.state.store = store
    app.state.presence = Presence()
    app.state.feed = feed
    app.state.commands = CommandBus(settings.command_timeout_seconds)
    app.state.pending = PendingActions(timedelta(seconds=settings.action_confirm_seconds))
    app.state.scenes = settings.scene_list
    app.state.spotify = spotify
    app.state.brain = brain
    app.state.speech = speech
    app.state.basket = basket
    app.state.batch = batch
    app.state.life = life
    app.state.reports = Reports(
        store.engine, basket.store, life, writer, brain_is_out=lambda: batch.is_running
    )
    app.state.replies = SpokenReplies()
    app.include_router(api_router)
    app.include_router(joining_router)
    app.include_router(actions_router)
    app.include_router(assistant_router)
    app.include_router(nightly_router)
    app.include_router(basket_router)
    app.include_router(life_router)
    app.include_router(reports_router)
    app.include_router(agents_router)
    app.include_router(live_router)

    @app.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(status="ok", service="nexus-hub", version=__version__)

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        """Any bug answers with the same JSON shape as other errors, without inner details."""
        logger.error("Unexpected error on %s %s: %r", request.method, request.url.path, exc)
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal error in the hub; the details are in its log"},
        )

    if not secret_is_set(settings.pairing_secret):
        logger.warning("PAIRING_SECRET is not set in .env: the owner cannot sign in until it is")
    logger.info("Nexus hub %s ready (brain model: %s)", __version__, settings.brain_model)
    return app


app = create_app()

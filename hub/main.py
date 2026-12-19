"""FastAPI entry point for the Nexus hub.

Run with:  .\\scripts\\run_hub.ps1   (or: python -m uvicorn hub.main:app)
"""

import logging
from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

from hub import __version__
from hub.config import get_settings
from hub.devices import DeviceRegistry
from hub.devices import router as devices_router
from hub.security import secret_is_set

logger = logging.getLogger("nexus.hub")


class HealthResponse(BaseModel):
    """Body of GET /health. Used by the phone and agents to check the hub is up."""

    status: Literal["ok"]
    service: str
    version: str


def create_app() -> FastAPI:
    """Build the FastAPI app. A factory keeps setup in one place and easy to test."""
    settings = get_settings()
    logging.basicConfig(
        level=settings.log_level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    app = FastAPI(title="Nexus Hub", version=__version__)
    app.state.devices = DeviceRegistry()
    app.include_router(devices_router)

    @app.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(status="ok", service="nexus-hub", version=__version__)

    if not secret_is_set(settings.pairing_secret):
        logger.warning("PAIRING_SECRET is not set in .env: no device can connect until it is")
    logger.info("Nexus hub %s ready (brain model: %s)", __version__, settings.brain_model)
    return app


app = create_app()

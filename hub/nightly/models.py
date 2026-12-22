"""What a run of the nightly batch did."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class BatchStep(BaseModel):
    """One model: loaded once, used for all its photos, unloaded (NX-1305)."""

    kind: Literal["receipt", "meal"]
    model: str
    load_seconds: float = 0
    read_seconds: float = 0
    unload_seconds: float = Field(default=0, description="With loading the brain again")
    peak_vram_mb: int | None = Field(default=None, description="The whole GPU, at its highest")
    processed: int = 0
    failed: int = 0
    problem: str | None = Field(default=None, description="Why the rest still waits")


class BatchRun(BaseModel):
    started_at: datetime
    finished_at: datetime
    reason: Literal["night", "asked"]
    steps: list[BatchStep]


class BatchStart(BaseModel):
    waiting: int = Field(description="Photos that are read now. 0: nothing to do")

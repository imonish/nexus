"""The hub's SQLite tables (NX-301): devices, status, phone_status (Day 6) and actions_log.

Each class is a Pydantic model and a database table at once (SQLModel), so a row is
type-checked like every other model in the project. Access goes through SQLAlchemy, so moving
to Postgres later means changing DATABASE_URL, not this code.

SQLite stores datetimes without a time zone. The hub always writes UTC, and `as_utc` puts
the zone back when a row is read.
"""

from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, Index, event
from sqlalchemy.engine import make_url
from sqlmodel import Field, SQLModel, create_engine

from hub.config import REPO_ROOT


def utc_now() -> datetime:
    return datetime.now(UTC)


def as_utc(moment: datetime) -> datetime:
    """A datetime read back from SQLite, with its UTC zone restored."""
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


class Device(SQLModel, table=True):
    """A paired device. The hub keeps only a hash of its token, never the token itself."""

    __tablename__ = "devices"

    id: str = Field(primary_key=True, max_length=32)  # e.g. "legion", "yoga", "phone-app"
    kind: str = Field(max_length=16)  # "laptop" and "phone" run agents; "app" reads data
    token_hash: str = Field(max_length=64)  # SHA-256 of the token, in hex
    created_at: datetime
    last_seen: datetime | None = None  # when its latest status report arrived


class PairCode(SQLModel, table=True):
    """A one-time code that waits for a phone (hub/security/joining.py). Only its hash is kept."""

    __tablename__ = "pair_codes"

    code_hash: str = Field(primary_key=True, max_length=64)
    device_id: str = Field(max_length=32)
    kind: str = Field(max_length=16)
    expires_at: datetime

    def is_over(self, now: datetime) -> bool:
        return as_utc(self.expires_at) <= now


class StatusRecord(SQLModel, table=True):
    """One status report. The main numbers get their own columns for charts and queries;
    the full report is kept as JSON so nothing is lost."""

    __tablename__ = "status"
    __table_args__ = (Index("ix_status_device_received", "device_id", "received_at"),)

    id: int | None = Field(default=None, primary_key=True)
    device_id: str = Field(foreign_key="devices.id", ondelete="CASCADE")
    received_at: datetime = Field(index=True)  # the hub's clock
    collected_at: datetime  # the agent's clock
    cpu_percent: float
    ram_percent: float
    disk_percent: float
    battery_percent: float | None = None
    plugged_in: bool | None = None
    report_json: str


class PhoneStatusRecord(SQLModel, table=True):
    """One report from a phone (Day 6). Its own table, because a phone has no CPU, RAM or
    disk numbers; a new table is created by create_all without touching the old ones."""

    __tablename__ = "phone_status"
    __table_args__ = (Index("ix_phone_status_device_received", "device_id", "received_at"),)

    id: int | None = Field(default=None, primary_key=True)
    device_id: str = Field(foreign_key="devices.id", ondelete="CASCADE")
    received_at: datetime = Field(index=True)  # the hub's clock
    collected_at: datetime  # the phone's clock
    battery_percent: float | None = None
    battery_state: str | None = Field(default=None, max_length=16)
    latitude: float | None = None
    longitude: float | None = None
    report_json: str


class ActionLog(SQLModel, table=True):
    """The audit log: who did what, to which device, and how it ended."""

    __tablename__ = "actions_log"

    id: int | None = Field(default=None, primary_key=True)
    at: datetime = Field(index=True)
    actor: str = Field(max_length=40)  # "owner", a device id, or whoever tried and failed
    action: str = Field(max_length=40)  # e.g. "device.registered", "agent.refused"
    # No foreign key: the log must outlive a removed device.
    device_id: str | None = Field(default=None, max_length=40)
    result: str = Field(max_length=16)  # "ok", "refused" or "error"
    detail: str = ""


class BasketRecord(SQLModel, table=True):
    """One thing in the basket (NX-1101): a meal photo, a receipt photo or a note. The photo
    itself is a file; `result_json` is what a model read in it (Day 13), or the owner fixed."""

    __tablename__ = "basket"

    id: str = Field(primary_key=True, max_length=32)
    kind: str = Field(max_length=16)  # "meal", "receipt" or "note"
    status: str = Field(max_length=16, index=True)  # "pending", "processed" or "failed"
    created_at: datetime = Field(index=True)
    by: str = Field(max_length=40)
    text: str | None = None
    photo: str | None = Field(default=None, max_length=64)  # the file's name
    result_json: str | None = None


class BatchRunRecord(SQLModel, table=True):
    """One run of the nightly batch (NX-1304): its models, load times and peak GPU memory."""

    __tablename__ = "batch_runs"

    id: int | None = Field(default=None, primary_key=True)
    started_at: datetime = Field(index=True)
    run_json: str  # hub/nightly/models.py, BatchRun


class RoutineRecord(SQLModel, table=True):
    """Something the owner does on fixed days at a fixed time (NX-1201)."""

    __tablename__ = "routines"

    id: str = Field(primary_key=True, max_length=32)
    title: str = Field(max_length=60)
    time: str = Field(max_length=5)  # "18:30", in the phone's time zone
    days: str = Field(default="", max_length=7)  # "135": 0 = Sunday to 6 = Saturday
    ask_checkin: bool = True
    created_at: datetime


class CheckInRecord(SQLModel, table=True):
    """An answered check-in (NX-1203). No foreign key: it outlives its routine, for reports."""

    __tablename__ = "checkins"

    routine_id: str = Field(primary_key=True, max_length=32)
    day: date = Field(primary_key=True)
    title: str = Field(max_length=60)  # the routine's name on that day
    answer: str = Field(default="", max_length=3)  # "yes" or "no"
    answered_at: datetime = Field(default_factory=utc_now)


class PlaceEventRecord(SQLModel, table=True):
    """The phone left or reached home or college (NX-1204). Where that is, only it knows."""

    __tablename__ = "place_events"

    at: datetime = Field(primary_key=True)
    device_id: str = Field(primary_key=True, max_length=40)
    place: str = Field(primary_key=True, max_length=16)
    event: str = Field(max_length=8)  # "left" or "reached"


class SleepRecord(SQLModel, table=True):
    """How long the owner slept in the night before this day. They type it in (NX-1402)."""

    __tablename__ = "sleep"

    day: date = Field(primary_key=True)
    hours: float


class SummaryRecord(SQLModel, table=True):
    """A summary that the brain wrote (NX-1401), and for which facts, so it writes it only once."""

    __tablename__ = "summaries"

    key: str = Field(primary_key=True, max_length=20)  # "day 2026-12-23" or "week 2026-12-21"
    facts: str = Field(max_length=16)
    text: str


def resolve_database_url(database_url: str) -> str:
    """Make a relative SQLite path relative to the repo root, not to the current folder."""
    url = make_url(database_url)
    if url.get_backend_name() != "sqlite" or url.database in (None, "", ":memory:"):
        return database_url
    path = Path(url.database)
    if not path.is_absolute():
        path = REPO_ROOT / path
    # Written by hand: SQLAlchemy's own renderer percent-encodes "C:\" on Windows.
    query = "&".join(f"{key}={value}" for key, value in url.query.items())
    return f"sqlite:///{path.resolve().as_posix()}" + (f"?{query}" if query else "")


def _sqlite_settings(connection: Any, _record: Any) -> None:
    cursor = connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")  # SQLite ignores foreign keys unless asked
    cursor.execute("PRAGMA journal_mode=WAL")  # readers do not wait for the writer
    cursor.close()


def make_engine(database_url: str) -> Engine:
    """A database engine. Nothing is opened until the first query."""
    url = resolve_database_url(database_url)
    if not url.startswith("sqlite"):
        return create_engine(url)
    # The hub uses the database from several threads (asyncio.to_thread), so SQLite's
    # one-thread check is switched off; SQLAlchemy's pool hands out one connection per thread.
    engine = create_engine(url, connect_args={"check_same_thread": False})
    event.listen(engine, "connect", _sqlite_settings)
    return engine


def create_tables(engine: Engine) -> None:
    """Create the folder and any missing tables. Existing tables and rows are left alone."""
    database = engine.url.database
    if engine.url.get_backend_name() == "sqlite" and database and database != ":memory:":
        Path(database).parent.mkdir(parents=True, exist_ok=True)
    SQLModel.metadata.create_all(engine)

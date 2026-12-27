"""Shared test data and a hub on a throwaway database."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from hub.devices.protocol import BatteryStatus, ProcessInfo, StatusReport, SystemStatus
from hub.devices.store import Store
from hub.main import create_app
from tests.helpers import hub_client, hub_settings


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    """A running hub (lifespan included, so its tables exist) on its own SQLite file."""
    with hub_client(create_app(hub_settings(tmp_path))) as test_client:
        yield test_client


@pytest.fixture
def store(tmp_path: Path) -> Store:
    store = Store.from_settings(hub_settings(tmp_path))
    store.create_tables()
    store.retention = timedelta(hours=24)
    return store


@pytest.fixture
def report() -> StatusReport:
    """A realistic status report from a laptop running on battery."""
    return StatusReport(
        collected_at=datetime(2026, 12, 19, 18, 30, tzinfo=UTC),
        system=SystemStatus(
            hostname="YOGA",
            cpu_percent=12.5,
            cpu_count=8,
            ram_total_mb=16_000,
            ram_used_mb=8_000,
            ram_percent=50.0,
            disk_total_gb=512.0,
            disk_used_gb=256.0,
            disk_percent=50.0,
            uptime_seconds=3_600,
            battery=BatteryStatus(percent=80.0, plugged_in=False, minutes_left=150),
        ),
        process_count=120,
        top_processes=[
            ProcessInfo(pid=4_120, name="chrome.exe", cpu_percent=5.0, memory_mb=310.5),
            ProcessInfo(pid=7_788, name="Code.exe", cpu_percent=1.2, memory_mb=540.0),
        ],
    )


@pytest.fixture
def anyio_backend() -> str:
    """Tests marked `anyio` run on asyncio, like the hub."""
    return "asyncio"

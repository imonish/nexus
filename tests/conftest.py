"""Shared test data."""

from datetime import UTC, datetime

import pytest

from hub.protocol import BatteryStatus, ProcessInfo, StatusReport, SystemStatus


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

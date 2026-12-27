"""Unit tests for the status collector (NX-205). Most fake psutil's answers; the tests
that create a StatusCollector read this computer for real."""

import time
from collections import namedtuple
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import psutil

from agents.windows.collector import (
    MB,
    StatusCollector,
    battery_status,
    busiest_processes,
    cpu_busy_percent,
)
from hub.devices.protocol import StatusReport

# Shaped like psutil.cpu_times() on Windows, in seconds since the computer started.
CpuTimes = namedtuple("CpuTimes", "user system idle interrupt dpc")


def battery(percent: float, plugged_in: bool | None, seconds_left: int) -> SimpleNamespace:
    """Shaped like psutil.sensors_battery()."""
    return SimpleNamespace(percent=percent, power_plugged=plugged_in, secsleft=seconds_left)


def process(pid: int, name: str | None, cpu: float | None, memory_mb: float | None) -> dict:
    """Shaped like one psutil.process_iter(...).info dict."""
    memory = SimpleNamespace(rss=memory_mb * MB) if memory_mb is not None else None
    return {"pid": pid, "name": name, "cpu_percent": cpu, "memory_info": memory}


def test_cpu_busy_percent_is_the_time_not_spent_idle() -> None:
    earlier = CpuTimes(user=100, system=50, idle=850, interrupt=1, dpc=1)
    later = CpuTimes(user=110, system=55, idle=935, interrupt=1, dpc=1)  # 100 s, 85 idle

    assert cpu_busy_percent(earlier, later) == 15.0
    assert cpu_busy_percent(later, later) == 0.0  # no time passed


def test_cpu_time_going_backwards_is_ignored() -> None:
    earlier = CpuTimes(user=100, system=50, idle=850, interrupt=5, dpc=1)
    later = CpuTimes(user=110, system=60, idle=930, interrupt=4, dpc=1)

    assert cpu_busy_percent(earlier, later) == 20.0  # interrupt -1 counts as 0


def test_first_report_measures_the_cpu_even_from_another_thread() -> None:
    collector = StatusCollector(top_processes=1)
    busy_until = time.perf_counter() + 0.2
    while time.perf_counter() < busy_until:  # keep one core busy for a moment
        pass

    # The agent reads on a worker thread, where psutil.cpu_percent() would say 0.0.
    with ThreadPoolExecutor(max_workers=1) as worker:
        report = worker.submit(collector.collect).result()

    assert report.system.cpu_percent > 0


def test_on_battery_reports_minutes_left() -> None:
    status = battery_status(battery(64, False, 5_400))

    assert status is not None
    assert (status.percent, status.plugged_in, status.minutes_left) == (64, False, 90)


def test_plugged_in_has_no_time_left() -> None:
    status = battery_status(battery(100, True, psutil.POWER_TIME_UNLIMITED))

    assert status is not None
    assert status.plugged_in
    assert status.minutes_left is None


def test_unknown_time_left_is_none() -> None:
    status = battery_status(battery(40, False, psutil.POWER_TIME_UNKNOWN))

    assert status is not None
    assert status.minutes_left is None


def test_unknown_power_source_counts_as_unplugged() -> None:
    status = battery_status(battery(40, None, 3_600))

    assert status is not None
    assert not status.plugged_in


def test_pc_without_a_battery() -> None:
    assert battery_status(None) is None


def test_busiest_processes_come_first() -> None:
    rows = [
        process(10, "notepad.exe", 0.0, 20),
        process(11, "chrome.exe", 160.0, 400),
        process(12, "Code.exe", 0.0, 900),
        process(13, "game.exe", 320.0, 2_000),
    ]

    count, top = busiest_processes(rows, cpu_count=16, limit=3)

    assert count == 4
    # Highest CPU first; equal CPU is broken by memory (Code.exe before notepad.exe).
    assert [p.name for p in top] == ["game.exe", "chrome.exe", "Code.exe"]


def test_process_cpu_is_a_share_of_the_whole_cpu() -> None:
    _, [game] = busiest_processes([process(13, "game.exe", 320.0, 2_000)], cpu_count=16, limit=5)

    assert game.cpu_percent == 20.0  # 320% of one core is 20% of 16 cores
    assert game.memory_mb == 2_000.0


def test_idle_and_nameless_processes_are_skipped() -> None:
    rows = [
        process(0, "System Idle Process", 1_500.0, 0),
        process(9, None, 1.0, 1),
        process(8, "secure.exe", None, None),  # Windows would not tell us
    ]

    count, top = busiest_processes(rows, cpu_count=4, limit=10)

    assert count == 1
    assert (top[0].name, top[0].cpu_percent, top[0].memory_mb) == ("secure.exe", 0.0, 0.0)


def test_collects_a_valid_report_from_this_computer() -> None:
    report = StatusCollector(top_processes=5).collect()

    assert 0 <= report.system.cpu_percent <= 100
    assert report.system.ram_total_mb > 0
    assert report.system.uptime_seconds > 0
    assert 0 < len(report.top_processes) <= 5
    assert report.process_count >= len(report.top_processes)
    assert StatusReport.model_validate_json(report.model_dump_json()) == report

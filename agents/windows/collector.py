"""Read this laptop's status with psutil (NX-201: the system, NX-202: processes).

The psutil calls all live in StatusCollector. The functions above it only turn psutil's
answers into our models, so tests can feed them made-up data.
"""

import os
import socket
import time
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime
from typing import Any

import psutil

from hub.devices.protocol import BatteryStatus, ProcessInfo, StatusReport, SystemStatus

MB = 1024**2
GB = 1024**3
IDLE_PID = 0  # "System Idle Process" measures idle time; it is not a real program
PROCESS_FIELDS = ["pid", "name", "cpu_percent", "memory_info", "create_time"]
SYSTEM_DRIVE = os.environ.get("SystemDrive", "") + os.sep  # C:\ on Windows, / elsewhere


def cpu_busy_percent(earlier: Any, later: Any) -> float:
    """How busy the whole CPU was between two psutil.cpu_times() readings, 0-100.

    The same sum as psutil.cpu_percent(), which we cannot use: it remembers its last
    reading per thread, and the agent reads on a worker thread, so the first report
    always said 0%. A time that went backwards (Windows does this) counts as 0.
    """
    total = sum(max(0.0, after - before) for before, after in zip(earlier, later, strict=True))
    if total <= 0:
        return 0.0
    idle = max(0.0, later.idle - earlier.idle)
    return round(min(100.0, 100 * (total - idle) / total), 1)


def battery_status(battery: Any) -> BatteryStatus | None:
    """Turn psutil.sensors_battery() into a BatteryStatus. None means no battery."""
    if battery is None:
        return None
    plugged_in = bool(battery.power_plugged)
    seconds_left = int(battery.secsleft)  # negative means "unlimited" or "unknown"
    minutes_left = seconds_left // 60 if not plugged_in and seconds_left >= 0 else None
    return BatteryStatus(
        percent=min(max(battery.percent, 0), 100),
        plugged_in=plugged_in,
        minutes_left=minutes_left,
    )


def busiest_processes(
    rows: Iterable[Mapping[str, Any]], cpu_count: int, limit: int
) -> tuple[int, list[ProcessInfo]]:
    """Count every process and return the `limit` busiest: highest CPU, then memory.

    psutil gives a process's CPU as a share of ONE core, so a busy program on 16
    cores can show 800%. Dividing by the number of cores gives Task Manager's 0-100%.
    Values Windows would not let us read (None) count as 0.
    """
    processes = []
    for row in rows:
        if row.get("pid") == IDLE_PID or not row.get("name"):
            continue
        memory = row.get("memory_info")
        processes.append(
            ProcessInfo(
                pid=row["pid"],
                name=row["name"],
                cpu_percent=round((row.get("cpu_percent") or 0.0) / cpu_count, 1),
                memory_mb=round(memory.rss / MB, 1) if memory else 0.0,
                started_at=row.get("create_time"),
            )
        )
    processes.sort(key=lambda p: (p.cpu_percent, p.memory_mb), reverse=True)
    return len(processes), processes[:limit]


class StatusCollector:
    """Takes a StatusReport of this laptop each time collect() is called."""

    def __init__(self, top_processes: int = 15, apps: Iterable[str] = ()) -> None:
        self.top_processes = top_processes
        self.apps = sorted(apps)  # the AGENT_APPS names, so the phone can show buttons
        self.cpu_count = psutil.cpu_count() or 1
        # CPU use is measured between two readings, so take the first ones now: the
        # whole CPU's, and every process's. process_iter keeps its Process objects
        # between calls, so each process's clock starts here too.
        self._cpu_times = psutil.cpu_times()
        for _ in psutil.process_iter(["cpu_percent"]):
            pass

    def collect(self) -> StatusReport:
        rows = [process.info for process in psutil.process_iter(PROCESS_FIELDS, ad_value=None)]
        count, busiest = busiest_processes(rows, self.cpu_count, self.top_processes)
        return StatusReport(
            collected_at=datetime.now(UTC),
            system=self.system(),
            process_count=count,
            top_processes=busiest,
            apps=self.apps,
        )

    def system(self) -> SystemStatus:
        cpu_times = psutil.cpu_times()
        cpu_percent = cpu_busy_percent(self._cpu_times, cpu_times)
        self._cpu_times = cpu_times
        ram = psutil.virtual_memory()
        disk = psutil.disk_usage(SYSTEM_DRIVE)
        return SystemStatus(
            hostname=socket.gethostname(),
            cpu_percent=cpu_percent,
            cpu_count=self.cpu_count,
            ram_total_mb=ram.total // MB,
            ram_used_mb=ram.used // MB,
            ram_percent=ram.percent,
            disk_total_gb=round(disk.total / GB, 1),
            disk_used_gb=round(disk.used / GB, 1),
            disk_percent=disk.percent,
            uptime_seconds=int(time.time() - psutil.boot_time()),
            battery=battery_status(psutil.sensors_battery()),
        )

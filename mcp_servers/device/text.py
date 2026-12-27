"""Pure helpers of the device tools: matching app names, and turning data into sentences."""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime

from hub.devices.protocol import PhoneReport, ProcessInfo, StatusReport
from hub.schemas import DeviceSummary

TOP_APPS = 5
# What people say -> the process name on Windows, without ".exe".
ALIASES = {
    "google chrome": "chrome",
    "vs code": "code",
    "vscode": "code",
    "visual studio code": "code",
    "edge": "msedge",
    "microsoft edge": "msedge",
    "word": "winword",
    "powerpoint": "powerpnt",
    "file explorer": "explorer",
    "calculator": "calculatorapp",
    "calc": "calculatorapp",
    "task manager": "taskmgr",
    "teams": "ms-teams",
}


# Things to do to a device, not apps. Small models try close_app("lock") for "Lock my laptop".
DEVICE_ACTIONS = ("lock", "shut", "restart", "reboot", "sleep", "hibernate", "log off", "logout")
DEVICE_WORDS = frozenset({"laptop", "computer", "pc", "phone", "device", "windows"})


def is_device_action(app: str, device_ids: Iterable[str]) -> bool:
    text = plain_name(app)
    return text.startswith(DEVICE_ACTIONS) or text in DEVICE_WORDS or text in set(device_ids)


def plain_name(name: str) -> str:
    """ "Notepad.exe" -> "notepad", " the Chrome app " -> "chrome"."""
    text = " ".join(name.lower().split()).removesuffix(".exe")
    return text.removeprefix("the ").removesuffix(" app").strip()


def match_name(wanted: str, names: Iterable[str]) -> str | None:
    """The one name the user means: the same word, or the only one that contains it."""
    text = plain_name(wanted)
    if not text:
        return None
    names = list(names)
    for name in names:
        if plain_name(name) == text:
            return name
    close = [n for n in names if text in plain_name(n) or plain_name(n) in text.split()]
    return close[0] if len(close) == 1 else None


@dataclass(frozen=True)
class AppGroup:
    """Every process with the same name. Chrome alone runs about twenty."""

    name: str
    processes: list[ProcessInfo]

    @property
    def cpu_percent(self) -> float:
        return sum(p.cpu_percent for p in self.processes)

    @property
    def memory_mb(self) -> float:
        return sum(p.memory_mb for p in self.processes)

    @property
    def main(self) -> ProcessInfo:
        """The oldest process: the one that started the others, so closing it closes the app.
        Without start times (an older agent) the biggest one is the best guess."""
        known = [p for p in self.processes if p.started_at is not None]
        if known:
            return min(known, key=lambda p: (p.started_at, p.pid))
        return max(self.processes, key=lambda p: p.memory_mb)


def group_by_app(processes: Iterable[ProcessInfo]) -> dict[str, AppGroup]:
    groups: dict[str, list[ProcessInfo]] = defaultdict(list)
    for process in processes:
        groups[plain_name(process.name)].append(process)
    return {key: AppGroup(items[0].name, items) for key, items in groups.items()}


def find_app(wanted: str, groups: dict[str, AppGroup]) -> AppGroup | list[str]:
    """The running app the user means, or the names that could be meant (empty: none)."""
    text = plain_name(wanted)
    if not text:
        return []
    for key in (text, ALIASES.get(text, "")):
        if key in groups:
            return groups[key]
    close = [key for key in groups if text in key]
    if len(close) == 1:
        return groups[close[0]]
    return [groups[key].name for key in sorted(close)[:5]]


def describe_processes(laptop: DeviceSummary, processes: list[ProcessInfo], app: str) -> str:
    """Both rankings, always. When the model had to choose one, it sometimes asked for CPU and
    then answered a question about memory with it."""
    name = laptop.device_id
    groups = group_by_app(processes)
    if app.strip():
        found = find_app(app, groups)
        if isinstance(found, list):
            if found:
                return f"Running on {name} and matching '{app}': {', '.join(found)}."
            return f"No, {app} is not running on {name}."
        return f"Yes, {found.name} is running on {name}: {usage(found)}."
    if not groups:
        return f"No apps are running on {name}."
    by_cpu = sorted(groups.values(), key=lambda g: g.cpu_percent, reverse=True)[:TOP_APPS]
    by_memory = sorted(groups.values(), key=lambda g: g.memory_mb, reverse=True)[:TOP_APPS]
    lines = [
        f"Most CPU on {name}: {', '.join(f'{g.name} {g.cpu_percent:.1f}%' for g in by_cpu)}.",
        f"Most memory on {name}: {', '.join(f'{g.name} {megabytes(g)}' for g in by_memory)}.",
    ]
    if isinstance(laptop.status, StatusReport):
        system = laptop.status.system
        lines.append(
            f"In total {name} uses {system.cpu_percent:.0f}% of its CPU "
            f"and {system.ram_percent:.0f}% of its memory."
        )
    return "\n".join(lines)


def megabytes(group: AppGroup) -> str:
    # Always MB: with mixed units the 3B model took 900 MB for more than 2.6 GB.
    return f"{group.memory_mb:.0f} MB"


def usage(group: AppGroup) -> str:
    return f"{group.cpu_percent:.1f}% CPU, {megabytes(group)} memory"


def describe_device(device: DeviceSummary, now: datetime | None = None) -> str:
    now = now or datetime.now(UTC)
    name = f"{device.device_id} ({device.kind})"
    report = device.status
    battery = battery_text(report)
    if not device.online:
        seen = f", last seen {ago(now, device.last_seen)}" if device.last_seen else ""
        last = f" Its last known battery was {battery}." if battery else ""
        return f"{name} is offline{seen}.{last}"
    facts = [f"battery {battery}"] if battery else []
    if isinstance(report, StatusReport):
        system = report.system
        facts += [
            f"CPU {system.cpu_percent:.0f}%",
            f"memory {system.ram_percent:.0f}% used",
            f"disk {system.disk_percent:.0f}% used",
            f"on for {duration(system.uptime_seconds)}",
        ]
    return f"{name} is online: {', '.join(facts) or 'no details yet'}."


# Every fact twice, also as a "not". With only "on battery power" the 3B model answered "Is my
# laptop charging?" with "charging from battery power"; this wording cut such mistakes from
# 17 to 5 of 48 (docs/results/evaluation.md).
MAINS = "plugged in, running on mains power"
BATTERY = "not plugged in, not charging, running on battery"


def battery_text(report: StatusReport | PhoneReport | None) -> str:
    if isinstance(report, StatusReport) and report.system.battery:
        battery = report.system.battery
        # Windows does not say if a plugged-in battery is still filling up, so neither do we.
        return f"{battery.percent:.0f}%, {MAINS if battery.plugged_in else BATTERY}"
    if isinstance(report, PhoneReport) and report.battery:
        state = {
            "charging": ", plugged in and charging, running on mains power",
            "full": ", full and plugged in, running on mains power",
            "not_charging": ", plugged in but not charging, running on mains power",
            "unplugged": f", {BATTERY}",
            "unknown": "",
        }[report.battery.state]
        return f"{report.battery.percent:.0f}%{state}"
    return ""


def duration(seconds: float) -> str:
    minutes = int(seconds) // 60
    days, hours, minutes = minutes // 1440, minutes // 60 % 24, minutes % 60
    parts = [(days, "day"), (hours, "hour"), (minutes, "minute")]
    shown = [f"{n} {unit}{'' if n == 1 else 's'}" for n, unit in parts if n][:2]
    return " ".join(shown) or "less than a minute"


def ago(now: datetime, then: datetime) -> str:
    return f"{duration(max(0.0, (now - then).total_seconds()))} ago"

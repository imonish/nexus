"""Pure helpers of the device tools: matching app names, and turning data into sentences."""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime

from hub.protocol import PhoneReport, ProcessInfo, StatusReport
from hub.schemas import DeviceSummary

TOP_APPS = 8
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


def describe_processes(device_id: str, processes: list[ProcessInfo], sort_by: str, app: str) -> str:
    groups = group_by_app(processes)
    if app.strip():
        found = find_app(app, groups)
        if isinstance(found, list):
            if found:
                return f"Running on {device_id} and matching '{app}': {', '.join(found)}."
            return f"No, {app} is not running on {device_id}."
        return f"Yes, {found.name} is running on {device_id}: {usage(found)}."

    def rank(group: AppGroup) -> float:
        return group.memory_mb if sort_by == "memory" else group.cpu_percent

    top = sorted(groups.values(), key=rank, reverse=True)[:TOP_APPS]
    if not top:
        return f"No apps are running on {device_id}."
    what = "memory" if sort_by == "memory" else "CPU"
    lines = [f"{place}. {group.name}: {usage(group)}" for place, group in enumerate(top, 1)]
    # The answer comes first in words: a small model compares numbers badly.
    head = f"{top[0].name} uses the most {what} on {device_id}. All, highest first:"
    return "\n".join([head, *lines])


def usage(group: AppGroup) -> str:
    # Always MB: with mixed units the 3B model took 900 MB for more than 2.6 GB.
    return f"{group.cpu_percent:.1f}% CPU, {group.memory_mb:.0f} MB memory"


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


def battery_text(report: StatusReport | PhoneReport | None) -> str:
    if isinstance(report, StatusReport) and report.system.battery:
        battery = report.system.battery
        return (
            f"{battery.percent:.0f}%, {'plugged in' if battery.plugged_in else 'on battery power'}"
        )
    if isinstance(report, PhoneReport) and report.battery:
        state = {
            "charging": " and it is charging now",
            "full": ", full and plugged in",
            "not_charging": ", plugged in but not charging",
            "unplugged": ", on battery power",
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

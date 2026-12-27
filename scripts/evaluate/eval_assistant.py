"""Score the brain on data/eval/assistant.json (NX-704): does it call the right tool?

    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\eval_assistant.py
    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\eval_assistant.py --model granite4.2:3b --all

It uses the real model and the real MCP tools, but made-up devices: nothing on your laptops is
opened or closed, and the right answers never change. Takes about half a minute.
"""

import argparse
import asyncio
import json
import re
import statistics
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # run as a plain script

from pydantic import BaseModel, Field

from hub.brain.agent import Brain
from hub.brain.ollama import BrainUnavailable, OllamaChat
from hub.config import REPO_ROOT, get_settings
from hub.devices.protocol import (
    BatteryStatus,
    PhoneBattery,
    PhoneReport,
    ProcessInfo,
    StatusReport,
    SystemStatus,
)
from hub.schemas import ActionRequest, ActionResponse, AssistantReply, DeviceSummary
from mcp_servers.routine import RoutineLine

CASES = REPO_ROOT / "data" / "eval" / "assistant.json"
# Wrong in every answer: the model talking about itself instead of about Nexus.
NEVER = ("qwen", "alibaba", "language model")


class Case(BaseModel):
    ask: str
    tool: str | None  # "a|b": either is right; "a|": a, or no tool at all; null: no tool
    args: dict[str, str] = Field(default_factory=dict)  # arguments that must match
    pending: str = ""  # the process the confirmation must name
    says: list[str] = Field(default_factory=list)  # patterns the reply must contain
    fresh: bool = False  # written after the prompt was tuned, so an honest check of it
    never: list[str] = Field(default_factory=list)  # patterns it must not contain
    swapped: bool = False  # the laptop is plugged in and the phone is not, not the other way round


def app(pid: int, name: str, cpu: float, memory: float) -> ProcessInfo:
    return ProcessInfo(pid=pid, name=name, cpu_percent=cpu, memory_mb=memory, started_at=pid)


class PretendHub:
    """Two laptops and a phone that never change."""

    def __init__(self, swapped: bool = False) -> None:
        self.swapped = swapped
        self.results: list[ActionResponse] = []
        self.scenes = ["home", "focus"]

    async def devices(self) -> list[DeviceSummary]:
        now = datetime.now(UTC)
        laptop = StatusReport(
            collected_at=now,
            system=SystemStatus(
                hostname="LEGION",
                cpu_percent=23,
                cpu_count=16,
                ram_total_mb=16_000,
                ram_used_mb=13_120,
                ram_percent=82,
                disk_total_gb=512,
                disk_used_gb=363,
                disk_percent=71,
                uptime_seconds=5 * 3600 + 600,
                battery=BatteryStatus(percent=88 if self.swapped else 64, plugged_in=self.swapped),
            ),
            process_count=8,
            top_processes=[],
            apps=["calculator", "notepad"],
        )
        state = "unplugged" if self.swapped else "charging"
        phone = PhoneReport(collected_at=now, battery=PhoneBattery(percent=41, state=state))
        yesterday = now - timedelta(days=1)
        return [
            DeviceSummary(device_id="legion", online=True, status=laptop),
            DeviceSummary(device_id="phone", kind="phone", online=True, status=phone),
            DeviceSummary(device_id="yoga", online=False, last_seen=yesterday),
        ]

    async def processes(self, device_id: str) -> list[ProcessInfo]:
        return [
            app(100, "chrome.exe", 3.0, 2400),
            app(110, "chrome.exe", 1.0, 300),
            app(200, "Code.exe", 2.0, 900),
            app(300, "Spotify.exe", 0.5, 350),
            app(400, "blender.exe", 61.0, 1800),
            app(500, "ms-teams.exe", 0.2, 420),
            # Quiet ones: running, but in neither list of the five busiest.
            app(600, "Notepad.exe", 0.0, 60),
            app(700, "OUTLOOK.EXE", 0.0, 180),
        ]

    async def act(self, device_id: str, request: ActionRequest) -> ActionResponse:
        closing = request.action == "kill_process"
        if request.action == "run_scene":
            what, done = f"Run the {request.scene} scene", "Opened vscode and chrome"
        elif closing:
            what, done = f"Close {request.name}", ""
        else:
            what, done = f"Open {request.app}", f"Opened {request.app}"
        result = ActionResponse(
            action_id="eval",
            device_id=device_id,
            action=request.action,
            summary=f"{what} on {device_id}",
            state="needs_confirmation" if closing else "done",
            message=done,
        )
        self.results.append(result)
        return result


class PretendMusic:
    """A Spotify that always works."""

    async def play(self, words: str) -> str:
        return f"Playing {words or 'music'} on LEGION"

    async def pause(self) -> str:
        return "Paused the music"

    async def search(self, words: str) -> list[str]:
        return ["Blinding Lights by The Weeknd", "Starboy by The Weeknd"]


class PretendNotes:
    """Two notes, each with the words that lead to it (the real search is by meaning)."""

    NOTES = {
        r"bike|motor|service|brake": "Service the bike on Friday, ask for new brake pads",
        r"mom|mother|gift|present|birthday": "Mom's birthday gift: the blue scarf from the market",
    }

    async def save(self, text: str) -> None: ...

    async def search(self, words: str) -> list[tuple[str, str]]:
        found = [note for key, note in self.NOTES.items() if re.search(key, words.lower())]
        return [("18 December 2026", note) for note in found]


class PretendRoutines:
    """Three routines on a Wednesday: done, not done, and not answered yet."""

    async def add(self, title: str, time: str, days: list[int]) -> None: ...

    async def routines(self) -> list[RoutineLine]:
        return [
            RoutineLine(title="Drink water", time="08:00", days=list(range(7)), today="no"),
            RoutineLine(title="Take medicine", time="09:00", days=list(range(7)), today="yes"),
            RoutineLine(title="Gym", time="18:30", days=[1, 3, 5], today="open"),
        ]

    async def today(self) -> int:
        return 3


def problems(case: Case, reply: AssistantReply) -> list[str]:
    """Everything wrong with an answer. Empty: the case passes."""
    found = []
    wanted = (case.tool or "").split("|")
    used = [call.tool for call in reply.tool_calls]
    call = next((c for c in reply.tool_calls if c.tool in wanted), None)
    if (used and call is None) or (not used and "" not in wanted):
        found.append(f"used {', '.join(used) or 'no tool'}, wanted {case.tool or 'no tool'}")
    for name, value in case.args.items():
        given = str(call.args.get(name, "")) if call else ""
        # No device is fine: the tool then takes the only laptop that is online.
        if value not in given.lower() and not (given == "" and name == "device"):
            found.append(f"{name}={given!r}, wanted {value!r}")
    named = reply.pending_action.summary if reply.pending_action else ""
    if case.pending not in named or (named and not case.pending and "close_app" not in wanted):
        found.append(f"confirmation: {named or 'none'}, wanted {case.pending or 'none'}")
    text = reply.reply.lower()
    found += [f"does not say {p!r}" for p in case.says if not re.search(p, text)]
    found += [f"must not say {p!r}" for p in (*case.never, *NEVER) if re.search(p, text)]
    return found


async def run(model: str, show_all: bool) -> int:
    settings = get_settings()
    chat = OllamaChat(settings.ollama_url, model, settings.brain_timeout_seconds)
    brain = Brain(chat)
    cases = [Case.model_validate(c) for c in json.loads(CASES.read_text(encoding="utf-8"))]
    await chat.preload()
    times: list[float] = []
    score = {False: [0, 0], True: [0, 0]}  # fresh? -> [right, asked]
    for case in cases:
        started = time.perf_counter()
        try:
            reply = await brain.answer(
                PretendHub(case.swapped),
                PretendMusic(),
                PretendNotes(),
                PretendRoutines(),
                case.ask,
            )
        except BrainUnavailable as exc:
            print(f"Stopped: {exc}")
            return 2
        times.append(time.perf_counter() - started)
        wrong = problems(case, reply)
        score[case.fresh][0] += not wrong
        score[case.fresh][1] += 1
        if wrong or show_all:
            print(f"{'FAIL' if wrong else 'ok  '} {case.ask}\n       -> {reply.reply}")
            for problem in wrong:
                print(f"       ! {problem}")
    if model != settings.brain_model:
        await chat.unload()  # only the brain may stay in VRAM
    await chat.close()
    right = sum(good for good, _ in score.values())
    print(f"\n{model}: {right} of {len(cases)} right ({right / len(cases):.0%})")
    print(f"  tuning questions: {score[False][0]} of {score[False][1]}")
    print(f"  fresh questions:  {score[True][0]} of {score[True][1]}")
    print(f"  time per answer:  median {statistics.median(times):.2f} s, max {max(times):.2f} s")
    return 0 if right == len(cases) else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Score the brain on made-up devices")
    parser.add_argument("--model", default=get_settings().brain_model)
    parser.add_argument("--all", action="store_true", help="show right answers too")
    options = parser.parse_args()
    sys.exit(asyncio.run(run(options.model, options.all)))

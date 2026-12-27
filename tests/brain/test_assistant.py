"""Tests for the brain (NX-702) through POST /assistant/message.

The model is a script here, so the tests are fast, always the same and need no Ollama. How
well the real model picks tools is measured by scripts/evaluate/eval_assistant.py.
"""

import asyncio
import json
from collections.abc import Callable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from hub.brain.agent import MAX_ROUNDS, NOT_NAMED
from hub.brain.checks import asked_app, hides_numbers, made_up, meant_device, named_in
from hub.brain.ollama import (
    BrainUnavailable,
    ModelAnswer,
    OllamaChat,
    ToolRequest,
    read_answer,
)
from hub.brain.prompt import system_prompt
from hub.brain.shortcuts import NOT_YET, is_power_command, is_small_talk
from hub.brain.topics import is_about_music, is_about_scenes
from hub.devices.protocol import StatusReport
from hub.schemas import DeviceSummary
from hub.spotify import SpotifyError
from tests.helpers import OWNER, pair, wait_until

PROCESSES = [
    {"pid": 5, "name": "Spotify.exe", "cpu_percent": 1, "memory_mb": 300, "started_at": 10},
    {"pid": 6, "name": "Spotify.exe", "cpu_percent": 1, "memory_mb": 500, "started_at": 20},
]


def wants(name: str, /, **arguments: Any) -> ModelAnswer:
    return ModelAnswer(tools=[ToolRequest(name=name, arguments=arguments)])


class ScriptedModel:
    """Gives the prepared answers in order, and keeps what it was asked."""

    def __init__(self, *answers: ModelAnswer | Exception) -> None:
        self.answers = list(answers)
        self.seen: list[list[dict]] = []
        self.tools: list[dict] = []

    async def chat(self, messages: list[dict], tools: list[dict]) -> ModelAnswer:
        self.seen.append(list(messages))
        self.tools = tools
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer

    async def preload(self) -> None: ...

    async def unload(self) -> None: ...

    async def close(self) -> None: ...


@pytest.fixture
def background() -> Iterator[Callable[..., Future]]:
    with ThreadPoolExecutor(max_workers=2) as pool:
        yield pool.submit


def script(client: TestClient, *answers: ModelAnswer | Exception) -> ScriptedModel:
    model = ScriptedModel(*answers)
    client.app.state.brain.model = model
    return model


def ask(client: TestClient, text: str, headers: dict[str, str] = OWNER) -> httpx.Response:
    return client.post("/assistant/message", json={"text": text}, headers=headers)


def send_report(client: TestClient, agent: Any, report: StatusReport) -> None:
    ready = report.model_copy(update={"apps": ["notepad"]})
    agent.send_text(ready.model_dump_json())
    wait_until(lambda: any(d["status"] for d in client.get("/devices", headers=OWNER).json()))


def answer_agent(agent: Any, **fields: Any) -> dict:
    command = agent.receive_json()
    agent.send_text(json.dumps({"type": "result", "id": command["id"], "ok": True, **fields}))
    return command


def test_reads_a_status_with_a_tool_then_answers(client: TestClient, report: StatusReport) -> None:
    legion = pair(client, "legion")
    model = script(client, wants("get_status", device=None), ModelAnswer(text="It is at 80%."))
    with client.websocket_connect("/ws/agent", headers=legion) as agent:
        send_report(client, agent, report)
        body = ask(client, "battery?").json()

    assert body["reply"] == "It is at 80%."
    assert body["pending_action"] is None
    assert body["tool_calls"][0]["tool"] == "get_status"
    assert body["tool_calls"][0]["args"] == {}  # the model's null means "not given"
    assert body["timings_ms"]["brain"] >= 0
    # The second question to the model carried the tool's result.
    assert model.seen[1][-1]["role"] == "tool"
    assert "battery 80%" in model.seen[1][-1]["content"]
    assert [t["function"]["name"] for t in model.tools][:2] == ["get_status", "list_processes"]


def test_open_app_runs_and_the_hub_writes_the_reply(
    client: TestClient, report: StatusReport, background: Callable[..., Future]
) -> None:
    legion, phone = pair(client, "legion"), pair(client, "phone", kind="phone")
    model = script(client, wants("open_app", app="Notepad"))
    with client.websocket_connect("/ws/agent", headers=legion) as agent:
        send_report(client, agent, report)
        waiting = background(ask, client, "open notepad", phone)
        assert answer_agent(agent, message="Opened notepad")["app"] == "notepad"
        body = waiting.result(5).json()

    assert body["reply"] == "Opened notepad."
    assert len(model.seen) == 1  # no second model call that could tell another story
    log = client.get("/actions", headers=OWNER).json()
    actions = {(e["actor"], e["action"], e["detail"]) for e in log}
    assert ("phone", "assistant.asked", "open_app") in actions  # the tool, not the question
    assert any(e[:2] == ("phone", "action.open_app") for e in actions)


def test_close_app_waits_for_the_same_person_to_confirm(
    client: TestClient, report: StatusReport, background: Callable[..., Future]
) -> None:
    legion, phone = pair(client, "legion"), pair(client, "phone", kind="phone")
    other = pair(client, "browser", kind="app")
    script(client, wants("close_app", app="spotify"))
    with client.websocket_connect("/ws/agent", headers=legion) as agent:
        send_report(client, agent, report)
        waiting = background(ask, client, "close spotify", phone)
        assert answer_agent(agent, processes=PROCESSES)["action"] == "list_processes"
        body = waiting.result(5).json()
        pending = body["pending_action"]
        assert pending["state"] == "needs_confirmation"
        assert pending["summary"] == "Close Spotify.exe (PID 5) on legion"  # the main process
        assert "Please confirm" in body["reply"]
        assert "closed" not in body["reply"].lower()

        confirm = f"/actions/{pending['action_id']}/confirm"
        assert client.post(confirm, headers=other).status_code == 403
        done = background(client.post, confirm, headers=phone)
        assert answer_agent(agent, message="Closed Spotify.exe (PID 5)")["pid"] == 5
        assert done.result(5).json()["state"] == "done"


def test_close_app_needs_an_app_the_owner_named(client: TestClient, report: StatusReport) -> None:
    legion = pair(client, "legion")
    script(client, wants("close_app", app="notepad"))
    with client.websocket_connect("/ws/agent", headers=legion) as agent:
        send_report(client, agent, report)
        body = ask(client, "Make the Legion quiet").json()
    assert body["reply"] == NOT_NAMED
    assert body["pending_action"] is None
    assert named_in("please exit google chrome", "Chrome.exe")
    assert named_in("shut VS Code", "vscode") is False  # one word the owner did not say
    assert named_in("shut VS Code", "VS Code")


def test_the_tool_and_not_the_model_chooses_the_laptop() -> None:
    assert meant_device("How much space is left on the laptop?", "yoga") == "laptop"
    assert meant_device("Do I need to charge my mobile?", "phone") == "my phone"
    assert meant_device("Is the Yoga laptop on?", "yoga") == "yoga"  # named, so it stands
    assert meant_device("Which of them is offline?", "yoga") == "yoga"
    assert meant_device("How are my devices?", "") == ""


class PretendSpotify:
    async def play(self, words: str = "") -> str:
        if words == "nothing":
            raise SpotifyError("Spotify found no song for 'nothing'")
        return f"Playing {words} on LEGION"

    async def close(self) -> None: ...


def test_plays_a_song_and_logs_it(client: TestClient) -> None:
    client.app.state.spotify = PretendSpotify()
    model = script(client, wants("play_music", song="Blinding Lights"))
    assert (
        ask(client, "play Blinding Lights").json()["reply"] == "Playing Blinding Lights on LEGION."
    )
    assert len(model.seen) == 1  # a song title never reaches the model as an instruction
    assert "play_music" in [t["function"]["name"] for t in model.tools]
    script(client, wants("play_music", song="nothing"))
    body = ask(client, "play nothing").json()
    assert body["reply"] == "Spotify found no song for 'nothing'."
    log = client.get("/actions", headers=OWNER).json()
    assert [e["result"] for e in log if e["action"] == "music.play"] == ["error", "ok"]


def test_i_am_home_runs_the_scene(client: TestClient) -> None:
    pair(client, "legion")
    model = script(client, wants("run_scene", scene="home"))
    reply = ask(client, "I'm home").json()["reply"]
    assert reply == "'legion' is offline: its agent is not connected."  # it did try
    assert "Scenes: home" in model.seen[0][0]["content"]


def test_extra_tools_are_offered_only_when_they_fit(client: TestClient) -> None:
    """More tools made the 3B model worse at everything (62 -> 57 of 62)."""
    model = script(client, ModelAnswer(text="ok"))
    ask(client, "Is Spotify running?")
    assert len(model.tools) == 4
    assert "Scenes" not in model.seen[0][0]["content"]
    assert is_about_music("Pause the music") and is_about_music("put on some jazz")
    assert not is_about_music("Stop the music app Spotify")
    assert is_about_scenes("activate focus", ["home", "focus"])
    assert not is_about_scenes("close discord", ["home", "focus"])


def test_a_made_up_tool_gets_a_second_chance(client: TestClient) -> None:
    client.app.state.spotify = PretendSpotify()
    model = script(client, ModelAnswer(), wants("sing"), wants("play_music", song="it"))
    assert ask(client, "resume the song").json()["reply"] == "Playing it on LEGION."
    assert "Your tools: get_status" in model.seen[1][-1]["content"]
    assert "no tool called sing" in model.seen[2][-1]["content"]


def test_small_talk_gets_no_tools(client: TestClient) -> None:
    model = script(client, ModelAnswer(text="Good morning!"))
    assert ask(client, "Good morning Nexus!").json()["reply"] == "Good morning!"
    assert model.tools == []
    # Without this line the real model said "I'm Qwen, created by Alibaba Cloud".
    assert model.seen[0][0]["content"].startswith("You are Nexus")
    assert is_small_talk("Great, that worked")
    assert not is_small_talk("Hi, is my phone charging?")
    assert not is_small_talk("ok close chrome")


def test_a_quiet_app_is_not_reported_as_closed(
    client: TestClient, report: StatusReport, background: Callable[..., Future]
) -> None:
    """The model asked for all apps, so it would only have seen the five busiest."""
    legion = pair(client, "legion")
    model = script(client, wants("list_processes"), ModelAnswer(text="Yes, it is."))
    busy = [
        {"pid": n, "name": f"busy{n}.exe", "cpu_percent": 9, "memory_mb": 900} for n in range(1, 7)
    ]
    quiet = {"pid": 9, "name": "Notepad.exe", "cpu_percent": 0, "memory_mb": 50}
    with client.websocket_connect("/ws/agent", headers=legion) as agent:
        send_report(client, agent, report)
        waiting = background(ask, client, "Is Notepad running on my laptop?")
        answer_agent(agent, processes=[*busy, quiet])
        waiting.result(5)
    assert model.seen[1][-1]["content"].startswith("Yes, Notepad.exe is running on legion")


def test_finds_the_app_in_a_question() -> None:
    questions = {
        "Is Notepad still open?": "Notepad",
        "is vs code running": "vs code",
        "Did I leave the Chrome browser running?": "Chrome",
        "Do I have Word open on the Legion?": "Word",
        "Is anything heavy running on my laptop?": "",
        "Is my laptop running out of memory?": "",
        "Is the Legion running hot?": "",
        "Is there a game running?": "",
        "Which apps are open?": "",
    }
    for question, app in questions.items():
        assert asked_app(question, ["legion", "yoga"]) == app, question


def test_a_how_question_gets_the_numbers_not_an_opinion(
    client: TestClient, report: StatusReport
) -> None:
    legion = pair(client, "legion")
    opinion = ModelAnswer(text="It is running smoothly, no issues detected.")
    with client.websocket_connect("/ws/agent", headers=legion) as agent:
        send_report(client, agent, report)
        script(client, wants("get_status"), opinion)
        assert "battery 80%" in ask(client, "How is my Legion doing?").json()["reply"]
        script(client, wants("get_status"), opinion)
        assert ask(client, "Is my laptop okay?").json()["reply"] == opinion.text

    assert not hides_numbers("How is it?", "battery 80%", "It is at 80%.")
    assert not hides_numbers("How is it?", "No device is paired.", "Nothing is paired.")
    assert not hides_numbers("Show me the battery", "battery 80%", "It is fine.")  # not "how"


def test_power_commands_need_no_model(client: TestClient) -> None:
    pair(client, "yoga")
    model = script(client, ModelAnswer(text="Done, I restarted it"))
    assert ask(client, "Please restart the Yoga laptop").json()["reply"] == NOT_YET
    assert model.seen == []
    ids = ["legion", "yoga"]
    for text in ("Turn off the Legion", "lock my pc", "Shut down my laptop now", "reboot yoga"):
        assert is_power_command(text, ids), text
    for text in ("Turn off Spotify on my laptop", "shut VS Code", "why did my laptop restart"):
        assert not is_power_command(text, ids), text


def test_a_protected_process_stays_protected(
    client: TestClient, report: StatusReport, background: Callable[..., Future]
) -> None:
    legion = pair(client, "legion")
    script(client, wants("close_app", app="lsass"))
    lsass = [{"pid": 9, "name": "lsass.exe", "cpu_percent": 0, "memory_mb": 9}]
    with client.websocket_connect("/ws/agent", headers=legion) as agent:
        send_report(client, agent, report)
        waiting = background(ask, client, "close lsass")
        answer_agent(agent, processes=lsass)
        body = waiting.result(5).json()
    assert body["reply"] == "Nexus never closes lsass.exe: Windows needs it."
    assert body["pending_action"] is None


def test_offline_laptop_is_said_in_words(client: TestClient) -> None:
    pair(client, "legion")
    script(client, wants("close_app", app="spotify"))
    body = ask(client, "close spotify").json()
    assert body["reply"] == "'legion' is offline: its agent is not connected."


def test_wrong_arguments_go_back_to_the_model(client: TestClient) -> None:
    model = script(client, wants("close_app", name="x", app=5), ModelAnswer(text="Which app?"))
    assert ask(client, "close 5").json()["reply"] == "Which app?"
    assert "validation error" in model.seen[1][-1]["content"]


def test_a_model_that_never_stops_is_stopped(client: TestClient) -> None:
    model = script(client, wants("get_status"))
    body = ask(client, "How are my devices?").json()
    assert len(model.seen) == MAX_ROUNDS
    assert body["reply"] == "No devices are paired with this hub yet."


def test_no_brain_is_a_clear_error(client: TestClient) -> None:
    script(client, BrainUnavailable("The brain is not running. Start Ollama"))
    response = ask(client, "hello")
    assert response.status_code == 502
    assert "Start Ollama" in response.json()["detail"]


def test_who_may_ask_and_what(client: TestClient) -> None:
    legion = pair(client, "legion")
    script(client, ModelAnswer(text="Hi"))
    assert ask(client, "hello", {}).status_code == 401
    assert ask(client, "hello", legion).status_code == 403  # a laptop only reports
    assert ask(client, "").status_code == 422
    assert ask(client, "x" * 1001).status_code == 422


def test_reads_tool_calls_written_as_text() -> None:
    call = '{"name": "open_app", "arguments": {"app": "notepad"}}'
    answer = read_answer({"content": f"<tool_call>\n{call}\n</tool_call>"})
    assert answer.text == ""
    assert answer.tools == [ToolRequest(name="open_app", arguments={"app": "notepad"})]
    broken = read_answer({"content": "Hi", "tool_calls": [{"function": {"arguments": {}}}]})
    assert broken == ModelAnswer(text="Hi")


def test_the_prompt_names_devices_but_not_their_numbers(report: StatusReport) -> None:
    laptop = DeviceSummary(
        device_id="legion", online=True, status=report.model_copy(update={"apps": ["notepad"]})
    )
    prompt = system_prompt([laptop, DeviceSummary(device_id="browser", kind="app", online=True)])
    assert "- legion: laptop, can open: notepad" in prompt
    assert "80" not in prompt  # the battery: the model must read a fresh one with a tool
    assert "browser" not in prompt
    assert "none paired yet" in system_prompt([])


@pytest.mark.parametrize(
    ("answer", "message"),
    [
        (httpx.Response(404), "not installed"),
        (httpx.Response(500), "not running"),
        (httpx.ConnectError("refused"), "not running"),
        (httpx.ReadTimeout("slow"), "too long"),
    ],
)
def test_ollama_problems_are_readable(answer: httpx.Response | Exception, message: str) -> None:
    def handle(_request: httpx.Request) -> httpx.Response:
        if isinstance(answer, Exception):
            raise answer
        return answer

    async def run() -> None:
        chat = OllamaChat("http://ollama", "qwen2.5:3b", 5)
        chat._client = httpx.AsyncClient(
            base_url="http://ollama", transport=httpx.MockTransport(handle)
        )
        await chat.chat([], [])

    with pytest.raises(BrainUnavailable, match=message):
        asyncio.run(run())


PLUGGED = "legion is online: battery 88%, plugged in, running on mains power, disk 71% used."
UNPLUGGED = "legion is online: battery 17%, not plugged in, not charging, running on battery."


@pytest.mark.parametrize(
    ("facts", "answer"),
    [
        (UNPLUGGED, "Your laptop is charging from battery power."),
        (UNPLUGGED, "The laptop is plugged in and currently on battery power."),
        (UNPLUGGED, "It has 17% battery, fully charged."),
        (PLUGGED, "Your laptop is running on battery power."),
        (PLUGGED, "It's not currently plugged in."),
        (PLUGGED, "It is at 98%."),
    ],
)
def test_an_answer_that_the_tool_did_not_give_is_noticed(facts: str, answer: str) -> None:
    assert made_up(facts, answer)


@pytest.mark.parametrize(
    ("facts", "answer"),
    [
        (UNPLUGGED, "It isn't charging right now, 17% left."),
        (UNPLUGGED, "Yes, it needs charging."),
        (PLUGGED, "It is plugged in and charging, 88%."),
        (PLUGGED, "No, it is not running on battery."),
        (PLUGGED, "It's not fully charged yet."),
        (PLUGGED, "The disk has 29% free."),
    ],
)
def test_a_true_answer_is_left_alone(facts: str, answer: str) -> None:
    assert not made_up(facts, answer)

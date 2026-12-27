"""The brain as an MCP client (NX-702): question -> tool calls -> answer.

1. Ask the MCP server which tools exist and offer them to the model.
2. The model answers, or asks for tools. We call them through MCP and give back the results.
3. Repeat, at most MAX_ROUNDS times.

There is one MCP server each for the devices, music, notes and routines; the model sees one
list of tools.

After an action (open or close an app, run a scene, play music) the hub writes the reply
itself, from what really happened. A 3B model will happily say "I closed Spotify" while the
action is still waiting for the PIN, and that sentence must never reach the owner. It also
saves a second model call, and a song title never gets to give the model instructions.
"""

import asyncio
import logging
import time
from typing import Any, Protocol

from mcp import Client, Tool
from starlette.datastructures import State

from hub.brain.checks import asked_app, hides_numbers, made_up, meant_device, named_in
from hub.brain.devices import HubDevices
from hub.brain.music import HubMusic
from hub.brain.notes import HubNotes, note_tools, own_words
from hub.brain.ollama import BrainUnavailable, ChatModel, Message, ModelAnswer, ToolRequest
from hub.brain.prompt import EXTRA_RULES, SMALL_TALK, system_prompt
from hub.brain.routines import HubRoutines, cannot_do, is_own_title, routine_tools, what_was_said
from hub.brain.shortcuts import NOT_YET, is_power_command, is_small_talk
from hub.brain.topics import is_about_music, is_about_notes, is_about_scenes
from hub.schemas import ActionResponse, AssistantReply, ToolCallEntry
from hub.security.auth import Caller
from mcp_servers.device import DeviceBackend, build_device_server
from mcp_servers.music import MusicBackend, build_music_server
from mcp_servers.notes import NoteBackend, build_notes_server
from mcp_servers.routine import RoutineBackend, build_routine_server

logger = logging.getLogger("nexus.hub.brain")

MAX_ROUNDS = 4
MAX_CALLS_PER_ROUND = 4
SUMMARY_LENGTH = 200
# The result of these tools is the answer, word for word.
FINAL_TOOLS = frozenset(
    {
        "open_app",
        "close_app",
        "run_scene",
        "play_music",
        "pause_music",
        "find_songs",
        "save_note",
        "add_routine",
        "list_routines",
    }
)
ROUTINE_TOOLS = ("add_routine", "list_routines")
NOT_NAMED = f"Say which app to close, for example: close Notepad. {NOT_YET}"
GIVE_UP = "Sorry, I could not work that out. Please try saying it another way."


def tool_schema(tool: Tool) -> dict[str, Any]:
    """An MCP tool -> the format Ollama wants. Both use JSON Schema for the arguments."""
    return {
        "type": "function",
        "function": {
            "name": tool.name,
            "description": " ".join((tool.description or "").split()),
            "parameters": tool.input_schema,
        },
    }


def shorten(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= SUMMARY_LENGTH else line[: SUMMARY_LENGTH - 1] + "…"


def sentence(text: str) -> str:
    text = text.strip()
    return text if text.endswith((".", "?", "!")) else f"{text}."


class ActingBackend(DeviceBackend, Protocol):
    """A backend that also remembers what its actions led to."""

    results: list[ActionResponse]


class ToolOutcome:
    """The result of one tool call."""

    def __init__(self, request: ToolRequest, ok: bool, text: str) -> None:
        self.request = request
        self.ok = ok
        self.text = text
        # Wrong arguments are the model's mistake, not news for the owner: let it retry.
        self.retry = not ok and "validation error" in text

    def entry(self) -> ToolCallEntry:
        return ToolCallEntry(
            tool=self.request.name, args=self.request.arguments, result_summary=shorten(self.text)
        )


Toolbox = dict[str, Client]  # which MCP server has the tool


async def call_tool(
    toolbox: Toolbox, request: ToolRequest, question: str, devices: list[str], titles: list[str]
) -> ToolOutcome:
    # A model writes null for "not given"; the tools' defaults expect it to be missing.
    request.arguments = {k: v for k, v in request.arguments.items() if v is not None}
    if isinstance(device := request.arguments.get("device"), str):
        request.arguments["device"] = meant_device(question, device)
    if request.name == "list_processes" and not request.arguments.get("app"):
        request.arguments["app"] = asked_app(question, devices)
    if request.name == "close_app" and not named_in(question, str(request.arguments.get("app"))):
        logger.info("Refused close_app for an app the question does not name")
        return ToolOutcome(request, False, NOT_NAMED)
    if request.name in ROUTINE_TOOLS:
        title = request.arguments.get("title")
        request.arguments = what_was_said(request.name, title, question, titles)
        if request.name == "add_routine" and not is_own_title(question, str(title or "")):
            text = "validation error: the title must be the user's own words"
            return ToolOutcome(request, False, text)
    client = toolbox.get(request.name)
    if client is None:  # the model made up a tool; it may try again with a real one
        return ToolOutcome(request, False, f"validation error: no tool called {request.name}")
    result = await client.call_tool(request.name, request.arguments)
    text = "\n".join(part.text for part in result.content if part.type == "text")
    text = text.removeprefix(f"Error executing tool {request.name}: ")
    return ToolOutcome(request, not result.is_error, text)


def action_reply(outcomes: list[ToolOutcome], waiting: ActionResponse | None) -> str:
    """What to say after an action, in our words and from its real result."""
    said = [
        sentence(o.text)
        for o in outcomes
        if not o.retry and not (o.request.name == "close_app" and o.ok and waiting)
    ]
    if waiting:
        said.append(f"{waiting.summary}? Unsaved work in it is lost. Please confirm.")
    return " ".join(dict.fromkeys(said))  # the same sentence only once


class Brain:
    def __init__(self, model: ChatModel) -> None:
        self.model = model

    async def ask(self, state: State, caller: Caller, text: str) -> AssistantReply:
        """Answer one question. Raises BrainUnavailable if the model cannot be reached."""
        started = time.perf_counter()
        reply = await self.answer(
            HubDevices(state, caller),
            HubMusic(state, caller),
            HubNotes(state, caller),
            HubRoutines(state, caller),
            text,
        )
        reply.timings_ms["brain"] = round((time.perf_counter() - started) * 1000)
        used = ", ".join(call.tool for call in reply.tool_calls) or "no tools"
        # The question itself is private: neither the log nor the audit log keeps it.
        logger.info("Answered %s in %d ms (%s)", caller.name, reply.timings_ms["brain"], used)
        await asyncio.to_thread(state.store.log, caller.name, "assistant.asked", None, "ok", used)
        return reply

    async def answer(
        self,
        hub: ActingBackend,
        music: MusicBackend,
        notes: NoteBackend,
        routines: RoutineBackend,
        text: str,
    ) -> AssistantReply:
        """The same, over any backend: scripts/evaluate/eval_assistant.py uses made-up devices."""
        if is_small_talk(text):
            hello = [{"role": "system", "content": SMALL_TALK}, {"role": "user", "content": text}]
            answer = await self.model.chat(hello, [])
            return AssistantReply(reply=answer.text or "Hello!")
        if is_power_command(text, [d.device_id for d in await hub.devices()]):
            return AssistantReply(reply=NOT_YET)
        if not own_words(text) and (sorry := cannot_do(text)):
            return AssistantReply(reply=sorry)
        titles = [line.title for line in await routines.routines()]
        about_routines = not own_words(text) and routine_tools(text, titles)
        failure: BrainUnavailable | None = None
        async with (
            Client(build_device_server(hub)) as devices,
            Client(build_music_server(music)) as player,
            Client(build_notes_server(notes)) as diary,
            Client(build_routine_server(routines)) as planner,
        ):
            try:
                clients = [devices]
                if about_routines:
                    clients = [planner]
                elif is_about_notes(text):
                    clients.append(diary)
                elif is_about_music(text):
                    clients.append(player)
                return await self._think(clients, hub, text, titles)
            except BrainUnavailable as exc:
                failure = exc  # raised in here, the MCP client would wrap it in a group
        raise failure

    async def _think(
        self, clients: list[Client], hub: ActingBackend, text: str, titles: list[str]
    ) -> AssistantReply:
        scenes = hub.scenes if is_about_scenes(text, hub.scenes) else []
        allowed = note_tools(text) | routine_tools(text, titles)
        tools: list[dict[str, Any]] = []
        toolbox: Toolbox = {}
        for client in clients:
            for tool in (await client.list_tools()).tools:
                if tool.name == "run_scene" and not scenes:
                    continue
                if tool.name in {*EXTRA_RULES, *ROUTINE_TOOLS} - allowed:
                    continue
                tools.append(tool_schema(tool))
                toolbox[tool.name] = client
        devices = await hub.devices()
        names = [device.device_id for device in devices]
        rules = system_prompt(
            devices,
            scenes,
            music="play_music" in toolbox,
            extra=[name for name in EXTRA_RULES if name in toolbox],
        )
        messages: list[Message] = [
            {"role": "system", "content": rules},
            {"role": "user", "content": text},
        ]
        calls: list[ToolCallEntry] = []
        facts: list[str] = []  # everything the tools said
        last_result = ""  # what they said last
        for _ in range(MAX_ROUNDS):
            if (words := own_words(text)) and "save_note" in toolbox and not calls:
                # "Save a note: buy milk" says it all. The model would only reword it.
                note = ToolRequest(name="save_note", arguments={"text": words})
                answer = ModelAnswer(tools=[note])
            elif "list_routines" in toolbox:
                # The model could only get this wrong: it took "Did I drink water?" for food.
                answer = ModelAnswer(tools=[ToolRequest(name="list_routines")])
            else:
                answer = await self.model.chat(messages, tools)
            if not answer.tools and not answer.text and not last_result:
                # It called a tool that does not exist ("resume_music"), which Ollama drops
                # without a word. Told which ones there are, it gets it right.
                names = ", ".join(toolbox)
                messages.append({"role": "user", "content": f"{text}\n(Your tools: {names}.)"})
                continue
            if not answer.tools:
                if last_result and (
                    hides_numbers(text, last_result, answer.text)
                    or made_up("\n".join(facts), answer.text)
                ):
                    logger.info("The answer did not fit the facts, so the tool's words go out")
                    answer.text = last_result
                answer.text = answer.text or last_result or GIVE_UP
                return AssistantReply(reply=answer.text, tool_calls=calls)
            outcomes: list[ToolOutcome] = []
            for request in answer.tools[:MAX_CALLS_PER_ROUND]:
                if request.name == "close_app" and self._waiting(hub):
                    break  # one confirmation at a time: the app shows one card per answer
                outcome = await call_tool(toolbox, request, text, names, titles)
                outcomes.append(outcome)
                calls.append(outcome.entry())
            if any(o.request.name in FINAL_TOOLS and not o.retry for o in outcomes):
                waiting = self._waiting(hub)
                return AssistantReply(
                    reply=action_reply(outcomes, waiting), tool_calls=calls, pending_action=waiting
                )
            messages.append(
                {
                    "role": "assistant",
                    "content": answer.text,
                    "tool_calls": [{"function": o.request.model_dump()} for o in outcomes],
                }
            )
            for outcome in outcomes:
                messages.append(
                    {
                        "role": "tool",
                        "tool_name": outcome.request.name,
                        "content": outcome.text,
                    }
                )
            if news := [outcome.text for outcome in outcomes if not outcome.retry]:
                facts += news
                last_result = "\n".join(dict.fromkeys(news))
        logger.warning("The model used %d rounds without an answer", MAX_ROUNDS)
        return AssistantReply(reply=last_result or GIVE_UP, tool_calls=calls)

    @staticmethod
    def _waiting(hub: ActingBackend) -> ActionResponse | None:
        return next((r for r in hub.results if r.state == "needs_confirmation"), None)

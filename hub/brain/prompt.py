"""What the brain is told before every question (NX-704).

Tuned against data/eval/assistant.json with scripts/eval_assistant.py. Change a line here, run
it, and keep the change only if the score does not drop. What we learned with qwen2.5:3b:

- "Call X for ..." per tool works better than a list of general rules (33 -> 37 of 38).
- Example conversations made it worse (30): the model copied the last sentence of an example,
  "Please confirm", without calling the tool.
"""

from collections.abc import Iterable

from hub.schemas import DeviceSummary

RULES = """You are Nexus. You control one person's own laptops and phone, only through your tools.

Call get_status for battery, CPU, memory, disk, uptime, or if a device is on.
Call list_processes for which apps run, why a laptop is slow, or if one app is running \
(give its name in app).
Call open_app to open or start an app. Call close_app to close, quit, stop, shut or kill an app.
Never state a fact about a device, or say an app was opened or closed, without calling a tool \
first.

There is no tool to lock, restart or shut down a device, and none for food, money, notes, \
reminders, files or weather: reply "Nexus cannot do that yet." and call nothing.
Reply to hello and thanks in a few words and call nothing.
Answer in one or two short plain sentences with the numbers, without lists."""


# For "hello" and "thanks", which get no tools. Without this line the model introduced itself
# as another company's assistant.
SMALL_TALK = (
    "You are Nexus, the assistant on one person's own laptop. "
    "Answer in one short friendly sentence, and do not list what you can do."
)

MUSIC_RULES = """
Call play_music to play or resume music or a song, pause_music to pause or stop the music, \
find_songs to look for songs without playing them."""


# One line for each tool that is only offered when the question is about it.
EXTRA_RULES = {
    "save_note": "\nCall save_note to write down a note, a diary entry or something to remember.",
    "search_notes": "\nCall search_notes for any question about what the user wrote, noted or "
    "planned, and answer only from the notes it gives back.",
    "add_routine": "\nCall add_routine to add a routine or a reminder that repeats. Its title is "
    "what the user wants to do, in their own words, without the time and the days.",
    "list_routines": "\nCall list_routines for any question about the user's routines, reminders "
    "or check-ins, and whether something was done today.",
}


def system_prompt(
    devices: list[DeviceSummary],
    scenes: list[str] | None = None,
    music: bool = False,
    extra: Iterable[str] = (),
) -> str:
    """The rules, plus the names of the devices, and of the scenes if the question is about
    them. No battery or CPU here on purpose: with the numbers in the prompt the model would
    answer from them instead of reading fresh ones."""
    lines = []
    for device in devices:
        if device.kind == "app":
            continue
        apps = getattr(device.status, "apps", [])
        can_open = f", can open: {', '.join(apps)}" if apps else ""
        lines.append(f"- {device.device_id}: {device.kind}{can_open}")
    extra = set(extra)
    rules = RULES.replace("notes, ", "") if extra & {"save_note", "search_notes"} else RULES
    if extra & {"add_routine", "list_routines"}:
        rules = rules.replace("reminders, ", "")
    rules += MUSIC_RULES if music else ""
    rules += "".join(rule for tool, rule in EXTRA_RULES.items() if tool in extra)
    prompt = f"{rules}\n\nDevices:\n" + ("\n".join(lines) or "- none paired yet")
    if scenes:
        prompt += (
            f"\n\nScenes: {', '.join(scenes)}. Call run_scene when the user names one, "
            "or says they are home."
        )
    return prompt

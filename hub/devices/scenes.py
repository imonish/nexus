"""Scenes (NX-901): one word that does several things on a laptop, e.g. "I'm home".

They are set in .env, in the same style as the apps a laptop may open:

    SCENES=home=vscode,chrome,music;focus=music-off,vscode

A step is the name of an app from that laptop's own AGENT_APPS list, or music:

    music               carry on playing (Spotify, NX-902)
    music:lofi beats    search for this and play it
    music-off           pause

A scene can only do what the app's buttons do without a PIN: open allowed apps and play or
pause music. It can never close anything, so it needs no confirmation either.
"""

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict

from hub.devices.protocol import APP_NAME_PATTERN

StepAction = Literal["open_app", "play_music", "pause_music"]
MAX_STEPS = 10


class SceneStep(BaseModel):
    model_config = ConfigDict(frozen=True)

    action: StepAction
    value: str = ""  # the app to open, or the words to search for

    @property
    def label(self) -> str:
        """For a person, e.g. "Open vscode"."""
        if self.action == "open_app":
            return f"Open {self.value}"
        if self.action == "play_music":
            return f"Play {self.value or 'music'}"
        return "Pause the music"


Scenes = dict[str, list[SceneStep]]


def parse_step(text: str) -> SceneStep:
    if text == "music-off":
        return SceneStep(action="pause_music")
    if text == "music" or text.startswith("music:"):
        return SceneStep(action="play_music", value=text.partition(":")[2].strip())
    if not re.fullmatch(APP_NAME_PATTERN, text):
        raise ValueError(f"step {text!r}: use an app name from AGENT_APPS, music or music-off")
    return SceneStep(action="open_app", value=text)


def parse_scenes(value: str) -> Scenes:
    """'home=vscode,music' -> {'home': [open vscode, play music]}"""
    scenes: Scenes = {}
    for entry in value.split(";"):
        if not entry.strip():
            continue
        name, separator, steps = entry.partition("=")
        name = name.strip().lower()
        if not separator or not re.fullmatch(APP_NAME_PATTERN, name):
            raise ValueError(f"{entry.strip()!r} must look like name=app,app,music")
        parsed = [parse_step(step.strip().lower()) for step in steps.split(",") if step.strip()]
        if not 1 <= len(parsed) <= MAX_STEPS:
            raise ValueError(f"scene {name!r} needs 1 to {MAX_STEPS} steps")
        scenes[name] = parsed
    return scenes


def in_words(names: list[str]) -> str:
    """['a', 'b', 'c'] -> 'a, b and c'"""
    return " and ".join(part for part in (", ".join(names[:-1]), names[-1]) if part)

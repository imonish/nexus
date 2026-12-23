"""Which groups of tools the model gets to see for a question (Day 9).

A 3B model gets worse with every extra tool. With the music and scene tools always there, the
score fell from 62 to 57 of 62, and it went wrong on questions that have nothing to do with
music ("close discord" -> "Nexus cannot do that yet"). So the device tools are always offered,
and the other groups only when the question sounds like them. That costs nothing: a wrong
guess here only means one group more, or the usual "cannot do that yet".
"""

import re
from collections.abc import Iterable

MUSIC = re.compile(
    r"\b(?:music|songs?|tracks?|albums?|playlists?|play|playing|replay|pause|unpause|resume|"
    r"put on|listen|singer|artist)\b",
    re.IGNORECASE,
)
# "Stop the music app Spotify" is about the app, not about the song.
AN_APP = re.compile(r"\bapps?\b", re.IGNORECASE)
NOTES = re.compile(
    r"\b(?:notes?|diary|journal|remember|remind me what|wrote|write (?:this |that )?down|"
    r"written down|did i (?:say|write|mention|plan|note))\b",
    re.IGNORECASE,
)
SCENE = re.compile(r"\b(?:scenes?|mode|home)\b", re.IGNORECASE)


def is_about_music(question: str) -> bool:
    """ "Spotify" alone is not enough: "Is Spotify running?" is about an app."""
    return MUSIC.search(question) is not None and AN_APP.search(question) is None


def is_about_notes(question: str) -> bool:
    return NOTES.search(question) is not None


def is_about_scenes(question: str, scenes: Iterable[str]) -> bool:
    said = question.lower()
    return SCENE.search(said) is not None or any(
        re.search(rf"\b{re.escape(scene)}\b", said) for scene in scenes
    )

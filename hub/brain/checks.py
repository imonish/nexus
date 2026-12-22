"""Checks on what the model asks for, against what the owner really said.

A 3B model sometimes fills in a name nobody mentioned. These two rules only compare its tool
call with the question, so they work the same for every app and device.
"""

import re

LAPTOP = re.compile(r"\b(?:laptop|computer|pc|notebook)\b", re.IGNORECASE)
PHONE = re.compile(r"\b(?:phone|mobile)\b", re.IGNORECASE)


def named_in(question: str, name: str) -> bool:
    """Did the owner say this name? For "Turn off the Legion" the model once tried to close
    Calculator and Notepad, which nobody had mentioned."""
    words = [w for w in re.findall(r"[a-z0-9]+", name.lower()) if w != "exe"]
    said = question.lower()
    return any(re.search(rf"\b{re.escape(word)}", said) for word in words)


def meant_device(question: str, device: str) -> str:
    """The device to use. "How much space is left on the laptop?" once asked the Yoga, which
    was off. When the owner says "the laptop" without a name, the tool chooses (the one that
    is online, or it asks which), not the model."""
    if not device or named_in(question, device):
        return device
    if LAPTOP.search(question):
        return "laptop"
    if PHONE.search(question):
        return "my phone"
    return device

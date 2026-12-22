"""Checks on what the model asks for and says, against what the owner said and the tool found.

A 3B model sometimes fills in a name nobody mentioned, or an opinion no tool gave. These rules
only compare texts, so they work the same for every app and device.
"""

import re

LAPTOP = re.compile(r"\b(?:laptop|computer|pc|notebook)\b", re.IGNORECASE)
PHONE = re.compile(r"\b(?:phone|mobile)\b", re.IGNORECASE)
HOW = re.compile(r"\bhow\b", re.IGNORECASE)
DIGIT = re.compile(r"\d")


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


def hides_numbers(question: str, facts: str, answer: str) -> bool:
    """ "How is my Legion doing?" wants numbers. The model had just read "memory 86% used" and
    said "running smoothly, no issues detected", which it made up. Then the tool's own
    sentence is the better answer."""
    return bool(HOW.search(question) and DIGIT.search(facts) and not DIGIT.search(answer))

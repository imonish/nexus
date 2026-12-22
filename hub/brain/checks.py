"""Checks on what the model asks for and says, against what the owner said and the tool found.

A 3B model sometimes fills in a name nobody mentioned, or an opinion no tool gave. These rules
only compare texts, so they work the same for every app and device.
"""

import re
from collections.abc import Iterable

LAPTOP = re.compile(r"\b(?:laptop|computer|pc|notebook)\b", re.IGNORECASE)
PHONE = re.compile(r"\b(?:phone|mobile)\b", re.IGNORECASE)
HOW = re.compile(r"\bhow\b", re.IGNORECASE)
DIGIT = re.compile(r"\d")
# "Is Notepad still open", "Did I leave Word running", "Do I have the Chrome browser open".
IS_RUNNING = re.compile(
    r"\b(?:is|leave|left|have|got) (?:the |my |an? )?(?P<app>[\w.+-]+(?: [\w.+-]+){0,2}?)"
    r"(?: app| browser| program| window)?(?: (?:still|already|currently|now|also))*"
    r" (?:running|open|opened)\b",
    re.IGNORECASE,
)
NOT_AN_APP = re.compile(
    r"\b(?:any\w*|some\w*|every\w*|nothing|all|it|that|this|there|battery|storage|disk|memory|"
    r"fan|devices?|apps?|programs?|process(?:es)?)\b",
    re.IGNORECASE,
)

PERCENT = re.compile(r"(\d+(?:\.\d+)?) ?(?:%|percent\b)")
NEARLY_FULL = 95
# "not", then at most two words: "not currently charging". "Does not need charging" is advice.
NOT = r"(?:\bnot|n't|\bno longer)(?: (?!need)\w+){0,2} "
SAYS = r"(?:\bis|\bare|'s|\band|\bbut|,|\bcurrently|\balready|\bstill|\bnow) "
ON_BATTERY = r"\b(?:on|off|from|using|via) (?:its |the )?battery\b(?! (?:level|percent|at|is|of))"
FULL = r"(?:fully charged|full battery|battery is full|battery full)\b"
# What a text says about power. The "not" forms come first and are cut out once found, so that
# "not plugged in" does not count as "plugged in" too.
POWER_WORDS = [
    (re.compile(NOT + ON_BATTERY.removeprefix(r"\b")), "plugged in"),
    (re.compile(NOT + r"(?:plugged|connected)|\bunplugged\b"), "on battery"),
    (re.compile(NOT + r"charging\b"), "not charging"),
    (re.compile(rf"(?:{NOT}|\b(?:almost|nearly|until|once) (?:it's |it is )?){FULL}"), ""),
    (re.compile(ON_BATTERY), "on battery"),
    (re.compile(SAYS + r"(?:plugged in|connected to)|\bmains power\b"), "plugged in"),
    (re.compile(SAYS + r"charging\b"), "charging"),
    (re.compile(FULL), "full"),
]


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


def power_claims(text: str) -> set[str]:
    """What a text says about power: "plugged in", "on battery", "charging", ..."""
    left = text.lower().replace("\u2019", "'")
    claims = set()
    for pattern, claim in POWER_WORDS:
        left, times = pattern.subn(" ~ ", left)
        if times and claim:
            claims.add(claim)
    return claims


def percentages(text: str) -> set[int]:
    return {round(float(number)) for number in PERCENT.findall(text)}


def made_up(facts: str, answer: str) -> bool:
    """Does the answer claim something about power, or a percentage, that no tool said?

    For a laptop on battery the model said "it is plugged in", and "fully charged" at 17%.
    Then the owner gets the tool's own sentence. A false alarm only costs a nicer sentence."""
    known, numbers = power_claims(facts), percentages(facts)
    if "plugged in" in known and "not charging" not in known:
        known.add("charging")
    if any(number >= NEARLY_FULL for number in numbers) or "full and plugged in" in facts:
        known.add("full")
    free = {100 - number for number in numbers}  # "71% used" is also "29% free"
    return not (power_claims(answer) <= known and percentages(answer) <= numbers | free)


def asked_app(question: str, devices: Iterable[str]) -> str:
    """The app in "Is Notepad running on my laptop?", or "". The model often leaves it out, gets
    only the five busiest apps back, and then says a quiet Notepad is not running."""
    match = IS_RUNNING.search(question)
    if match is None:
        return ""
    app = match["app"]
    other = NOT_AN_APP.search(app) or LAPTOP.search(app) or PHONE.search(app)
    return "" if other or any(named_in(app, device) for device in devices) else app

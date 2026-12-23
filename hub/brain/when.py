"""The time and the days in "Remind me to drink water at half past 6 in the evening on weekdays".

A 3B model turns "7 PM" into 07:00 now and then, and a wrong reminder is worse than none. These are
plain rules, so the same words always give the same time.
"""

import re

NUMBERS = dict(
    zip(
        "one two three four five six seven eight nine ten eleven twelve".split(),
        range(1, 13),
        strict=True,
    )
)
HOUR = rf"(?P<hour>\d{{1,2}}|{'|'.join(NUMBERS)})"
HALF_DAY = r"(?P<half>a\.?\s?m\b\.?|p\.?\s?m\b\.?)"
# The surest way of saying it first. A number alone ("2 glasses") is not a time.
TIMES = [
    re.compile(rf"\bhalf past {HOUR}\b(?:\s*{HALF_DAY})?", re.IGNORECASE),
    re.compile(rf"\bquarter (?P<quarter>past|to) {HOUR}\b(?:\s*{HALF_DAY})?", re.IGNORECASE),
    re.compile(rf"\b{HOUR}[:.](?P<minute>[0-5]\d)(?:\s*{HALF_DAY})?", re.IGNORECASE),
    re.compile(rf"\b{HOUR}\s*{HALF_DAY}", re.IGNORECASE),
    re.compile(rf"\b{HOUR} o'?\s?clock\b", re.IGNORECASE),
    re.compile(rf"\bat {HOUR}\b(?!\s*(?:%|percent|minutes?|hours?))", re.IGNORECASE),
]
NAMED = {"noon": "12:00", "midday": "12:00", "midnight": "00:00"}
LATE = re.compile(r"\b(?:afternoon|evening|tonight|night|dinner)\b", re.IGNORECASE)

DAYS = ("sun", "mon", "tue", "wed", "thu", "fri", "sat")
DAY = re.compile(
    r"\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:days?)?\b", re.IGNORECASE
)
EVERY_DAY = re.compile(
    r"\b(?:every ?day|daily|each day|all days|every (?:single )?"
    r"(?:morning|afternoon|evening|night))\b",
    re.IGNORECASE,
)
WEEKDAYS = re.compile(r"\b(?:week ?days?|working days?|work days?)\b", re.IGNORECASE)
WEEKEND = re.compile(r"\bweek ?ends?\b", re.IGNORECASE)


def said_time(text: str) -> str | None:
    """ "at 7 in the evening" -> "19:00". None if the words hold no time, or an impossible one."""
    text = text.replace("\u2019", "'")
    for word, time in NAMED.items():
        if re.search(rf"\b{word}\b", text, re.IGNORECASE):
            return time
    for pattern in TIMES:
        if match := pattern.search(text):
            break
    else:
        return None
    found = match.groupdict()
    word = found["hour"].lower()
    hour = NUMBERS.get(word) or int(word)
    minute = int(found.get("minute") or 0)
    if "half past" in match[0].lower():
        minute = 30
    elif quarter := found.get("quarter"):
        hour, minute = (hour, 15) if quarter.lower() == "past" else (hour - 1, 45)
    half = (found.get("half") or "").lower()
    if half and hour <= 12:
        hour = hour % 12 + (12 if half.startswith("p") else 0)
    elif 0 < hour < 12 and LATE.search(text):
        hour += 12
    return f"{hour:02}:{minute:02}" if 0 <= hour <= 23 else None


def said_days(text: str) -> list[int]:
    """0 = Sunday, like the app. Empty if the words name no days."""
    if WEEKDAYS.search(text):
        return [1, 2, 3, 4, 5]
    if WEEKEND.search(text):
        return [0, 6]
    if named := {DAYS.index(match[1][:3].lower()) for match in DAY.finditer(text)}:
        return sorted(named)
    return list(range(7)) if EVERY_DAY.search(text) else []

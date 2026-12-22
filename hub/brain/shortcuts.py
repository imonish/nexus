"""Two kinds of questions the model gets wrong too often, handled by plain rules (NX-1003).

- "Good morning", "Thanks, that worked": the 3B model likes to call a tool anyway. Without
  tools in its hands it just answers.
- "Turn off the Legion", "Restart my laptop": Nexus cannot do it yet, and the model tried to
  close apps instead. The answer is always the same, so no model is needed.

Rules like these are only for whole sentences that can mean one thing. Everything else goes to
the model.
"""

import re
from collections.abc import Iterable

NOT_YET = "Nexus cannot lock, restart or shut down a device yet."

SMALL_TALK = re.compile(
    r"(?:hi|hello|hey|good (?:morning|afternoon|evening|night)|thanks?|thank you|thx|great|nice|"
    r"cool|perfect|awesome|well done|good job|ok|okay|bye|goodbye|see you|"
    r"that (?:worked|helped|works)|it worked|nexus|there|very much|a lot|so much|all|for that|"
    r"[\s,.!])+",
    re.IGNORECASE,
)
POWER_WORDS = (
    r"(?:shut ?down|turn off|switch off|power off|restart|reboot|lock|unlock|sleep|hibernate|"
    r"log out of|put to sleep|shut)"
)
DEVICE_NOUNS = ("laptop", "computer", "pc", "phone", "device", "machine", "system", "windows")


def is_small_talk(question: str) -> bool:
    return SMALL_TALK.fullmatch(question.strip()) is not None


def is_power_command(question: str, device_ids: Iterable[str]) -> bool:
    """ "Please restart my yoga laptop now" yes; "Turn off Spotify on my laptop" no."""
    nouns = "|".join(re.escape(word) for word in (*DEVICE_NOUNS, *device_ids))
    pattern = (
        rf"(?:please |can you |could you |nexus,? )*{POWER_WORDS} "
        rf"(?:(?:my|the|this) )?(?:{nouns})(?: (?:{nouns}))?(?: down| off)?"
        r"(?: now| please| for me)*"
    )
    return re.fullmatch(pattern, question.strip(" .!?"), re.IGNORECASE) is not None

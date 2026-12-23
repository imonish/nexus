"""Let the brain write the summary, and keep it honest (NX-1401).

A 3B model writes nice sentences and wrong numbers. So the hub gives it finished numbers such as
"3 of 5" and "₹412". Take those out of its answer, and no digit may be left. If one is, or
the brain is not there, the hub's own plain sentence is used instead.
"""

import logging
import re
from typing import Protocol

from pydantic import BaseModel

from hub.readers.model import JsonModel, ReaderUnavailable, Unreadable

logger = logging.getLogger("nexus.hub.reports")

MAX_SUMMARY = 280
QUESTION = """You write the short summary in a personal diary app. Write one or two short, friendly
sentences to the owner about {period}. Start with "You". Use all of these facts and nothing else:
{facts}
Rules: copy every number in digits, exactly as given. Do not calculate, guess, judge or give
advice. No greeting.
Example: You slept 9 hours, spent ₹35 and did 1 of 6 check-ins.
"""
# In a diary these are opinions about health or money, which nobody asked for.
JUDGING = re.compile(
    r"\b(should|need to|try to|too (much|many|little|few)|unhealthy|only|(in)?consistent)\b", re.I
)
# "two of five" could be wrong and has no digit to check, so numbers must be in digits.
IN_WORDS = re.compile(
    r"\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty"
    r"|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|half|twice)\b",
    re.I,
)


# "How was your week?", "Have a great day ahead!": nobody can answer a report.
SMALL_TALK = re.compile(r"(?<=[.!?] )([^.!?]*\?|Have an? [^.!?]*[.!])(?=\s|$)")


class Summary(BaseModel):
    summary: str


class Writer(Protocol):
    async def write(self, period: str, facts: list[str], numbers: list[str]) -> str | None: ...


def flat(text: str) -> str:
    """Another dash, "to" or "out of" does not make a number wrong."""
    text = re.sub(r"\s*[‐-―−]\s*|(?<=\d)\s+to\s+(?=\d)", "-", text)
    return re.sub(r"\s+", " ", re.sub(r"\bout of\b", "of", text)).strip()


def is_honest(summary: str, numbers: list[str]) -> bool:
    left = flat(summary).lower()
    for phrase in sorted(map(flat, numbers), key=len, reverse=True):
        # Not inside a longer number: "₹412" is not in "₹4120".
        left = re.sub(rf"(?<![\d.,]){re.escape(phrase.lower())}(?![\d]|[.,]\d)", " ", left)
    return not any(found.search(left) for found in (re.compile(r"\d"), JUDGING, IN_WORDS))


class BrainWriter:
    def __init__(self, brain: JsonModel) -> None:
        self.brain = brain

    async def write(self, period: str, facts: list[str], numbers: list[str]) -> str | None:
        """The brain's sentence, or None when it is not there or not to be trusted."""
        question = QUESTION.format(period=period, facts="\n".join(f"- {fact}" for fact in facts))
        try:
            answer = await self.brain.ask(question, Summary)
        except (ReaderUnavailable, Unreadable):
            return None
        summary = SMALL_TALK.sub("", " ".join(answer.summary.split())).strip()
        if not summary or len(summary) > MAX_SUMMARY or not is_honest(summary, numbers):
            logger.info("The brain's summary had something that is not in the facts")
            return None
        return summary

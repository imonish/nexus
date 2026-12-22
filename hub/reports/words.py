"""Let the brain write the summary, and keep it honest (NX-1401).

A 3B model writes nice sentences and wrong numbers. So the hub gives it finished phrases such as
"3 of 5 check-ins". Take those phrases out of its answer, and no digit may be left. If one is, or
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
sentences to the owner ("you") about {period}, using only these facts:
{facts}
Rules: copy every number with its words exactly as given. Do not calculate, add, guess or give
advice. Do not mention anything that is not in the facts. No greeting.
"""
# In a diary these are opinions about health or money, which nobody asked for.
JUDGING = re.compile(r"\b(should|need to|try to|too (much|many|little|few)|unhealthy)\b", re.I)


class Summary(BaseModel):
    summary: str


class Writer(Protocol):
    async def write(self, period: str, facts: list[str], phrases: list[str]) -> str | None: ...


def flat(text: str) -> str:
    """Models like to swap dashes and spaces; that does not make a number wrong."""
    return re.sub(r"\s+", " ", re.sub(r"[‐-―−]|\s+to\s+(?=\d)", "-", text)).strip()


def is_honest(summary: str, phrases: list[str]) -> bool:
    left = flat(summary).lower()
    for phrase in sorted(map(flat, phrases), key=len, reverse=True):
        left = left.replace(phrase.lower(), " ")
    return not re.search(r"\d", left) and not JUDGING.search(left)


class BrainWriter:
    def __init__(self, brain: JsonModel) -> None:
        self.brain = brain

    async def write(self, period: str, facts: list[str], phrases: list[str]) -> str | None:
        """The brain's sentence, or None when it is not there or not to be trusted."""
        question = QUESTION.format(period=period, facts="\n".join(f"- {fact}" for fact in facts))
        try:
            answer = await self.brain.ask(question, Summary)
        except (ReaderUnavailable, Unreadable):
            return None
        summary = " ".join(answer.summary.split())
        if not summary or len(summary) > MAX_SUMMARY or not is_honest(summary, phrases):
            logger.info("The brain's summary had something that is not in the facts")
            return None
        return summary

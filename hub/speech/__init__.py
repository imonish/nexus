"""Hearing and speaking (Day 8): faster-whisper and Piper, both on the CPU."""

from hub.speech.engine import SpeechEngine, SpeechError, UnreadableAudio
from hub.speech.replies import SpokenReplies, spoken

__all__ = ["SpeechEngine", "SpeechError", "SpokenReplies", "UnreadableAudio", "spoken"]

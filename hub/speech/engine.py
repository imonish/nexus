"""Speech to text with faster-whisper (NX-802) and text to speech with Piper (NX-803).

Both run on the CPU, so the 6 GB of GPU memory stays free for the brain. The models load once,
at the first use or when the hub starts (SPEECH_PRELOAD), and then stay in normal RAM.

The packages are in requirements-ai.txt. They are imported only when needed, so the hub (and
its tests) also run without them; voice then answers with a clear error.
"""

import io
import logging
import threading
import time
import wave
from typing import Any

from hub.config import Settings

logger = logging.getLogger("nexus.hub.speech")

LANGUAGE = "en"
# Whisper hears names better when it has seen them. Without this, "Legion" can become "region".
VOCABULARY = "Nexus, Legion, Yoga, Notepad, calculator, Chrome, Spotify, VS Code, Discord, CPU."


class SpeechError(Exception):
    """Voice cannot work on this hub now. The message is safe to show."""


class UnreadableAudio(SpeechError):
    """The upload is not a sound file we can read."""


class SpeechEngine:
    """Blocking on purpose: the routes call it with asyncio.to_thread()."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._whisper: Any = None
        self._voice: Any = None
        # One question at a time: two at once would only make both slower.
        self._hear_lock = threading.Lock()
        self._speak_lock = threading.Lock()

    def _load_whisper(self) -> Any:
        if self._whisper is None:
            try:
                from faster_whisper import WhisperModel
            except ImportError:
                raise SpeechError(
                    "Voice is not installed on the hub (requirements-ai.txt)"
                ) from None
            started = time.perf_counter()
            s = self._settings
            try:
                self._whisper = WhisperModel(
                    s.whisper_model,
                    device=s.whisper_device,
                    compute_type=s.whisper_compute_type,
                    # Without this it asks huggingface.co for a newer model at every start.
                    # Nexus is local-first: only scripts/setup/download_models.py goes online.
                    local_files_only=True,
                )
            except Exception as exc:  # a missing or broken download
                logger.exception("Whisper did not load")
                raise SpeechError(
                    "The hub could not load its speech model (scripts/setup/download_models.py)"
                ) from exc
            logger.info(
                "Whisper %s loaded in %.1f s", s.whisper_model, time.perf_counter() - started
            )
        return self._whisper

    def _load_voice(self) -> Any:
        if self._voice is None:
            path = self._settings.piper_voice
            if not path.exists():
                raise SpeechError(
                    "The hub's voice file is missing (scripts/setup/download_models.py)"
                )
            try:
                from piper_tts import PiperVoice
            except ImportError:
                raise SpeechError(
                    "Voice is not installed on the hub (requirements-ai.txt)"
                ) from None
            self._voice = PiperVoice.load(str(path))
        return self._voice

    def preload(self) -> None:
        """Load both now. A failure is only logged: typed questions work without them."""
        try:
            with self._hear_lock:
                self._load_whisper()
            with self._speak_lock:
                self._load_voice()
        except SpeechError as exc:
            logger.warning("Voice not loaded: %s", exc)

    def transcribe(self, audio: bytes) -> str:
        """What was said. Empty if nobody spoke. Reads m4a, webm, wav... (through PyAV)."""
        with self._hear_lock:
            model = self._load_whisper()
            try:
                segments, _info = model.transcribe(
                    io.BytesIO(audio),
                    language=LANGUAGE,
                    beam_size=1,  # commands are short; a wider search only costs time
                    initial_prompt=VOCABULARY,
                    condition_on_previous_text=False,
                    vad_filter=True,  # skip silence, where Whisper invents words
                )
                return " ".join(segment.text.strip() for segment in segments).strip()
            except Exception as exc:  # PyAV has its own family of errors for bad files
                logger.warning("Could not read a recording: %s", type(exc).__name__)
                raise UnreadableAudio("The hub could not read that recording") from exc

    def speak(self, text: str) -> bytes:
        """The text as a WAV file."""
        with self._speak_lock:
            voice = self._load_voice()
            buffer = io.BytesIO()
            with wave.open(buffer, "wb") as wav_file:
                voice.synthesize_wav(text, wav_file)
            return buffer.getvalue()

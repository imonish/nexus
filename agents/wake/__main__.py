"""Run the wake word listener on the Legion:

.\\.venv\\Scripts\\python.exe -m agents.wake

It uses the default microphone, only while this runs. Stop it with Ctrl+C.
"""

import logging
import sys

import httpx

from agents.wake.config import WakeSettings
from agents.wake.listener import FRAME, RATE, Command, Event, HubVoice, Listener

logger = logging.getLogger("nexus.wake")


def beep(good: bool = True) -> None:
    if sys.platform == "win32":
        import winsound

        winsound.Beep(880 if good else 330, 120)


def play(wav: bytes) -> None:
    if sys.platform == "win32":
        import winsound

        winsound.PlaySound(wav, winsound.SND_MEMORY)


def main() -> int:
    logging.basicConfig(level="INFO", format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings = WakeSettings()
    token = settings.token.get_secret_value()
    if not token:
        logger.error(
            "WAKE_TOKEN is empty. Pair first: scripts\\devices\\pair_device.py wake --kind app"
        )
        return 1
    try:
        import sounddevice

        from agents.wake.listener import OpenWakeWordDetector

        listener = Listener(OpenWakeWordDetector(settings.word, settings.threshold))
    except ImportError as exc:
        logger.error("%s is missing: install requirements-ai.txt", exc.name)
        return 1

    with httpx.Client(base_url=settings.hub_url, timeout=90) as client:
        hub = HubVoice(client, settings.device_id, token)
        microphone = sounddevice.RawInputStream(
            samplerate=RATE, blocksize=FRAME, channels=1, dtype="int16"
        )
        with microphone:
            logger.info("Listening for %r. Ctrl+C stops it", settings.word.replace("_", " "))
            while True:
                frame, _overflowed = microphone.read(FRAME)
                event = listener.feed(bytes(frame))
                if event is Event.WOKE:
                    beep()
                elif event is Event.GAVE_UP:
                    beep(good=False)
                elif isinstance(event, Command):
                    microphone.stop()  # or it would hear its own answer
                    try:
                        answer = hub.ask(event.wav)
                        play(answer) if answer else beep(good=False)
                    except httpx.HTTPError as exc:
                        logger.warning("Cannot reach the hub: %s", type(exc).__name__)
                        beep(good=False)
                    microphone.start()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)

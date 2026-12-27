"""Measure how long a spoken command takes, step by step (NX-804).

    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\measure_voice.py

Needs the running hub. Piper speaks each test sentence, the hub hears it, answers and speaks
back, exactly like a question from the phone (only the phone's upload over Wi-Fi or 4G is
missing). Nothing is opened, and a proposed "close" is cancelled at once.
"""

import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # run as a plain script

import httpx

from hub.config import get_settings
from hub.speech import SpeechEngine

SENTENCES = [
    "How is my Legion doing?",
    "Is my phone charging?",
    "What is using the most memory on my laptop?",
    "Is Spotify running?",
    "Close Chrome.",
    "Hello Nexus.",
]
ROUNDS = 2
STEPS = ["hear", "brain", "speak", "total"]


def words(text: str) -> str:
    return "".join(c for c in text.lower() if c.isalnum() or c == " ").strip()


def main() -> int:
    settings = get_settings()
    voice = SpeechEngine(settings)
    recordings = [voice.speak(sentence) for sentence in SENTENCES]
    owner = {"Authorization": f"Bearer {settings.pairing_secret.get_secret_value()}"}
    rows: list[dict[str, float]] = []
    heard_right = 0
    with httpx.Client(
        base_url=f"http://127.0.0.1:{settings.hub_port}", headers=owner, timeout=90
    ) as hub:
        for _ in range(ROUNDS):
            for sentence, recording in zip(SENTENCES, recordings, strict=True):
                started = time.perf_counter()
                response = hub.post(
                    "/assistant/voice", content=recording, headers={"Content-Type": "audio/wav"}
                )
                if response.is_error:
                    print(f"{sentence}: HTTP {response.status_code} {response.text[:200]}")
                    return 1
                answer = response.json()
                sound = hub.get(answer["audio_url"] or "/health").content
                total = (time.perf_counter() - started) * 1000
                rows.append({**answer["timings_ms"], "total": total})
                right = words(answer["transcript"]) == words(sentence)
                heard_right += right
                print(
                    f"{total / 1000:5.2f} s  {'' if right else 'HEARD: '}{answer['transcript']}"
                    f"\n         -> {answer['reply']}  ({len(sound) // 1024} KB of sound)"
                )
                if answer["pending_action"]:
                    hub.post(f"/actions/{answer['pending_action']['action_id']}/cancel")
    print(f"\n{len(rows)} questions, {heard_right} heard word for word. Seconds:")
    print(f"{'step':8}{'median':>8}{'slowest':>9}")
    for step in STEPS:
        times = [row[step] / 1000 for row in rows]
        print(f"{step:8}{statistics.median(times):8.2f}{max(times):9.2f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

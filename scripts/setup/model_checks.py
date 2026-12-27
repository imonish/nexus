"""The individual model checks behind scripts/setup/check_models.py.

Each check gives one model a tiny task with a known answer and returns an Outcome.
Ollama checks unload every Ollama model first (the brain too), so the VRAM figure is
for that one model on its own.
"""

import base64
import io
import os
import re
import wave
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Any

import httpx
from pydantic import BaseModel

from hub.config import Settings

GB = 1024**3
SPOKEN_TEXT = "Nexus is online and ready."
RECEIPT_LINES = ["NEXUS MART", "Milk 1L      60.00", "Bread        40.00", "TOTAL       250.00"]
WAKE_WORD = "hey_jarvis"  # pre-trained stand-in until a "Hey Nexus" model is trained
VISION_QUESTION = "What colour is the circle in this image? Answer with one word."
# moondream gave an empty reply to every short question about the test image (3 of 3
# tries) but describes it correctly, so its check asks for a description instead.
VISION_DESCRIBE = "Describe this image."

Judge = Callable[[dict[str, Any]], tuple[bool, str]]


@dataclass
class Context:
    settings: Settings
    client: httpx.Client
    workdir: Path


class Outcome(BaseModel):
    ok: bool
    detail: str
    vram_gb: float | None = None
    cpu_share: float | None = None  # part of an Ollama model that spilled to the CPU


def shorten(text: str, limit: int = 60) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 3] + "..."


# --- Ollama (GPU) -------------------------------------------------------------


def tagged(model: str) -> str:
    """Ollama reports `moondream` as `moondream:latest`."""
    return model if ":" in model else f"{model}:latest"


def ollama_memory(client: httpx.Client, model: str) -> tuple[float | None, float | None]:
    """VRAM in GB and the share running on the CPU, for a loaded model."""
    for entry in client.get("/api/ps").json().get("models", []):
        if entry.get("name") == tagged(model):
            size, vram = entry.get("size", 0), entry.get("size_vram", 0)
            return vram / GB, (1 - vram / size) if size else None
    return None, None


def ollama_unload(client: httpx.Client, model: str) -> None:
    response = client.post("/api/generate", json={"model": model, "keep_alive": 0})
    if response.is_error:  # older Ollama versions refuse /api/generate for embedding models
        client.post("/api/embed", json={"model": model, "input": "", "keep_alive": 0})


def ollama_unload_all(client: httpx.Client) -> None:
    for entry in client.get("/api/ps").json().get("models", []):
        ollama_unload(client, entry["name"])


def ollama_check(
    ctx: Context, *, model: str, endpoint: str, payload: dict[str, Any], judge: Judge
) -> Outcome:
    ollama_unload_all(ctx.client)
    response = ctx.client.post(endpoint, json={"model": model, "keep_alive": "2m", **payload})
    if response.status_code == 404:
        return Outcome(ok=False, detail=f"not pulled, run: ollama pull {model}")
    response.raise_for_status()
    ok, detail = judge(response.json())
    vram_gb, cpu_share = ollama_memory(ctx.client, model)
    ollama_unload(ctx.client, model)
    return Outcome(ok=ok, detail=detail, vram_gb=vram_gb, cpu_share=cpu_share)


def reply_contains(word: str) -> Judge:
    """Pass when the reply has `word` as a whole word: "red" passes, "centered" does not."""
    pattern = re.compile(rf"\b{re.escape(word)}\b", re.IGNORECASE)

    def judge(data: dict[str, Any]) -> tuple[bool, str]:
        text = str(data.get("response", "")).strip()
        return pattern.search(text) is not None, shorten(text) or "(empty reply)"

    return judge


def judge_embedding(data: dict[str, Any]) -> tuple[bool, str]:
    vectors = data.get("embeddings") or [[]]
    return len(vectors[0]) > 0, f"{len(vectors[0])}-dimensional vector"


def red_circle_png() -> str:
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (256, 256), "white")
    ImageDraw.Draw(image).ellipse((48, 48, 208, 208), fill="red")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode()


def text_check(model: str, *, think: bool | None = None) -> Callable[[Context], Outcome]:
    payload: dict[str, Any] = {"prompt": "Reply with exactly one word: ready", "stream": False}
    if think is not None:
        payload["think"] = think
    judge = reply_contains("ready")
    return partial(
        ollama_check, model=model, endpoint="/api/generate", payload=payload, judge=judge
    )


def vision_check(model: str, *, prompt: str = VISION_QUESTION) -> Callable[[Context], Outcome]:
    def run(ctx: Context) -> Outcome:
        payload = {"prompt": prompt, "images": [red_circle_png()], "stream": False}
        judge = reply_contains("red")
        return ollama_check(
            ctx, model=model, endpoint="/api/generate", payload=payload, judge=judge
        )

    return run


def embed_check(model: str) -> Callable[[Context], Outcome]:
    payload = {"input": "Buy milk on the way home"}
    return partial(
        ollama_check, model=model, endpoint="/api/embed", payload=payload, judge=judge_embedding
    )


# --- Speech, OCR and wake word (CPU) ------------------------------------------


def check_piper(ctx: Context) -> Outcome:
    from piper_tts import PiperVoice

    voice_path = ctx.settings.piper_voice
    if not voice_path.exists():
        return Outcome(ok=False, detail=f"voice file missing: {voice_path}")
    voice = PiperVoice.load(str(voice_path))
    wav_path = ctx.workdir / "spoken.wav"
    with wave.open(str(wav_path), "wb") as wav_file:
        voice.synthesize_wav(SPOKEN_TEXT, wav_file)
    with wave.open(str(wav_path), "rb") as wav_file:
        audio_seconds = wav_file.getnframes() / wav_file.getframerate()
    return Outcome(ok=audio_seconds > 0.5, detail=f'said "{SPOKEN_TEXT}" ({audio_seconds:.1f} s)')


def check_whisper(ctx: Context) -> Outcome:
    from faster_whisper import WhisperModel

    wav_path = ctx.workdir / "spoken.wav"
    if not wav_path.exists():
        return Outcome(ok=False, detail="needs the audio from the speech-out check")
    s = ctx.settings
    model = WhisperModel(
        s.whisper_model, device=s.whisper_device, compute_type=s.whisper_compute_type
    )
    segments, _info = model.transcribe(str(wav_path), language="en", beam_size=1)
    text = " ".join(segment.text.strip() for segment in segments)
    heard = text.lower()
    return Outcome(ok="online" in heard and "ready" in heard, detail=f'heard "{shorten(text)}"')


def draw_receipt(path: Path) -> None:
    from PIL import Image, ImageDraw, ImageFont

    try:
        font = ImageFont.truetype("arial.ttf", 32)
    except OSError:
        font = ImageFont.load_default(size=32)
    image = Image.new("RGB", (560, 40 + 50 * len(RECEIPT_LINES)), "white")
    draw = ImageDraw.Draw(image)
    for row, line in enumerate(RECEIPT_LINES):
        draw.text((30, 25 + 50 * row), line, fill="black", font=font)
    image.save(path)


def check_ocr(ctx: Context) -> Outcome:
    # The models are already downloaded; skip PaddleX's slow check of its model servers.
    os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
    from paddleocr import PaddleOCR

    image_path = ctx.workdir / "receipt.png"
    draw_receipt(image_path)
    ocr = PaddleOCR(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        # PaddlePaddle 3.3 on Windows crashes in its oneDNN CPU path
        # ("ConvertPirAttribute2RuntimeAttribute not support"); see docs/guides/models.md.
        enable_mkldnn=False,
    )
    texts = [text for page in ocr.predict(str(image_path)) for text in page["rec_texts"]]
    return Outcome(ok=any("250.00" in text for text in texts), detail=shorten(" | ".join(texts)))


def check_wake_word(ctx: Context) -> Outcome:
    import numpy as np
    from openwakeword.model import Model

    model = Model(wakeword_models=[WAKE_WORD], inference_framework="onnx")
    scores = model.predict(np.zeros(1280, dtype=np.int16))  # 80 ms of silence
    top = max(scores.values(), default=1.0)
    return Outcome(ok=bool(scores) and top < 0.5, detail=f"score on silence {top:.3f}")

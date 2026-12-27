"""PaddleOCR in a process of its own (NX-1301).

PaddleOCR takes over a gigabyte of memory and Python never gives all of it back. A process that
ends does. So "unload the model" here means: end the process. It runs on the CPU, so the brain
can stay in the GPU memory beside it.
"""

import asyncio
import logging
import math
import os
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from statistics import median
from typing import Any

from hub.readers.model import ReaderUnavailable, Unreadable

logger = logging.getLogger("nexus.hub.readers")

Point = tuple[float, float]
_engine: Any = None  # only ever set inside the OCR process


def _start_engine() -> None:
    global _engine
    # The models are already downloaded; skip PaddleX's slow check of its model servers.
    os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
    from paddleocr import PaddleOCR

    _engine = PaddleOCR(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        enable_mkldnn=False,  # its oneDNN path crashes on Windows; see docs/guides/models.md
        # Measured: 10 s a receipt instead of 19, and the same text (docs/results/evaluation.md).
        # Lines are found on a smaller copy; they are still read in the full photo.
        text_det_limit_side_len=736,
        text_det_limit_type="max",
        text_recognition_batch_size=1,
    )


def _is_ready() -> bool:
    return _engine is not None


def _read_rows(jpeg: bytes) -> list[str]:
    import io

    import numpy as np
    from PIL import Image

    pixels = np.asarray(Image.open(io.BytesIO(jpeg)).convert("RGB"))[:, :, ::-1]
    pieces: list[tuple[str, list[Point]]] = []
    for page in _engine.predict(pixels):
        for text, box in zip(page["rec_texts"], page["rec_polys"], strict=True):
            if text.strip():
                pieces.append((text.strip(), [(float(x), float(y)) for x, y in box]))
    return rows(pieces)


def rows(pieces: list[tuple[str, list[Point]]]) -> list[str]:
    """Pieces of text with their corners -> lines, as a person reads them.

    OCR finds "TOTAL" and "250.00" as two pieces. On a photo taken at a slant they are not at
    the same height either, so we first turn everything back by the slant of the long pieces.
    """
    if not pieces:
        return []
    slants = [
        math.atan2(right[1] - left[1], right[0] - left[0])
        for _, (left, right, _, below) in pieces
        if math.dist(left, right) > 3 * math.dist(left, below)
    ]
    slant = median(slants) if slants else 0.0
    turned = []
    for text, corners in pieces:
        x = sum(corner[0] for corner in corners) / 4
        y = sum(corner[1] for corner in corners) / 4
        height = math.dist(corners[0], corners[3])
        level = y * math.cos(slant) - x * math.sin(slant)
        turned.append((level, x * math.cos(slant) + y * math.sin(slant), height, text))
    turned.sort()
    lines: list[list[tuple[float, float, float, str]]] = []
    for piece in turned:
        if lines and piece[0] - lines[-1][-1][0] < 0.5 * min(piece[2], lines[-1][-1][2]):
            lines[-1].append(piece)
        else:
            lines.append([piece])
    return [
        "  ".join(text for _, _, _, text in sorted(line, key=lambda piece: piece[1]))
        for line in lines
    ]


class OcrProcess:
    name = "PaddleOCR"

    def __init__(self) -> None:
        self._pool: ProcessPoolExecutor | None = None

    async def _run(self, work: Any, *args: Any) -> Any:
        if self._pool is None:
            raise ReaderUnavailable("The text reader is not started")
        try:
            return await asyncio.get_running_loop().run_in_executor(self._pool, work, *args)
        except BrokenProcessPool:  # PaddleOCR is not installed, or it ran out of memory
            logger.warning("The OCR process ended by itself")
            await self.stop()
            raise ReaderUnavailable("The text reader (PaddleOCR) does not start") from None

    async def start(self) -> None:
        self._pool = ProcessPoolExecutor(max_workers=1, initializer=_start_engine)
        await self._run(_is_ready)

    async def read(self, jpeg: bytes) -> list[str]:
        found = await self._run(_read_rows, jpeg)
        if not found:
            raise Unreadable("There is no text in this photo")
        return found

    async def stop(self) -> None:
        pool, self._pool = self._pool, None
        if pool is not None:
            await asyncio.to_thread(pool.shutdown, cancel_futures=True)

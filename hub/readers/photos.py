"""Get a photo ready for a model: the right way up and not larger than it needs to be."""

import io
from pathlib import Path

from hub.readers.model import Unreadable

# A phone photo has 12 million pixels or more; unpacked, a hostile one could fill the memory.
MAX_PIXELS = 60_000_000


def small_jpeg(path: Path, longest_side: int) -> bytes:
    """Phones store photos sideways with a note on how to turn them; models ignore that note."""
    from PIL import Image, ImageOps

    try:
        with Image.open(path) as image:
            if image.width * image.height > MAX_PIXELS:
                raise Unreadable("This photo is too large")
            upright = ImageOps.exif_transpose(image).convert("RGB")
    except (OSError, SyntaxError, ValueError):
        raise Unreadable("This photo file is damaged") from None
    upright.thumbnail((longest_side, longest_side))
    buffer = io.BytesIO()
    upright.save(buffer, format="JPEG", quality=92)
    return buffer.getvalue()

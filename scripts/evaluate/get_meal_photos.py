"""Download the 20 test meals listed in data/eval/meals/sources.json (NX-1404), about 6 MB.

    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\get_meal_photos.py --contact you@example.com

They come from Wikimedia Commons, where people share photos under free licences. sources.json
names each page and licence, because most of the licences ask for that.

Wikimedia's robot policy (https://wikitech.wikimedia.org/wiki/Robot_policy) asks a program to say
who runs it: an email address, a web page or a wiki user. Without that it answers 403. The contact
is only sent to Wikimedia, never saved here. One photo at a time with a pause, because it refuses
programs that ask too fast.
"""

import argparse
import json
import logging
import sys
import time
from io import BytesIO
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # run as a plain script

import httpx
from PIL import Image

from hub.config import REPO_ROOT

FOLDER = REPO_ROOT / "data" / "eval" / "meals"
HOST = ".wikimedia.org"
PAUSE = 2.0

logger = logging.getLogger("nexus.meal_photos")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--contact", required=True, help="your email, web page or wiki user")
    contact = parser.parse_args().contact
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    sources = json.loads((FOLDER / "sources.json").read_text("utf-8"))
    headers = {"User-Agent": f"nexus-meal-eval-bot/1.0 ({contact}) httpx/{httpx.__version__}"}
    with httpx.Client(headers=headers, timeout=30) as client:
        for source in sources:
            path = FOLDER / source["photo"]
            url = httpx.URL(source["url"])
            if path.exists():
                continue
            if url.scheme != "https" or not url.host.endswith(HOST):
                raise ValueError(f"Not a Wikimedia address: {url}")
            reply = client.get(url)
            reply.raise_for_status()
            Image.open(BytesIO(reply.content)).verify()  # a picture, not an error page
            path.write_bytes(reply.content)
            logger.info("%s: %s, %d KB", path.name, source["title"], len(reply.content) // 1024)
            time.sleep(PAUSE)


if __name__ == "__main__":
    main()

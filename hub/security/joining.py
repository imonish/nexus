"""Pair a phone by scanning a picture instead of typing an address and a token.

1. scripts/devices/pair_phone.py on the hub laptop makes a **one-time code** and shows it
   as a QR code.
2. The Nexus app scans it. (The phone's own camera works too: it opens GET /join on the hub, and
   the button there opens the app.)
3. The app sends the code to POST /join and gets its own token, once.

The code is short, because it can also be typed. That is safe: it works once, for ten minutes,
only inside the private network, and the guard stops an address after a few wrong tries.
In the link it stands after the "#", which a browser never sends, so it is in no log.
"""

import asyncio
import re
import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import Engine
from sqlmodel import Session, col, delete

from hub.database import PairCode, utc_now
from hub.devices.store import Store
from hub.security.tokens import hash_token

LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # without I, L, O, 0 and 1, which look alike
LENGTH = 8  # about 850 billion codes
LIFETIME = timedelta(minutes=10)

router = APIRouter(tags=["pairing"])


def clean_code(typed: str) -> str:
    """'k7mp-2xqa' -> 'K7MP2XQA'"""
    return re.sub(r"[\s-]", "", typed).upper()


class PairCodes:
    """The codes that wait for a phone. Only their hashes are stored."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def create(self, device_id: str, kind: str) -> str:
        """A new code for this device. An older one for the same device stops working."""
        code = "".join(secrets.choice(LETTERS) for _ in range(LENGTH))
        now = utc_now()
        with Session(self.engine) as session:
            session.exec(
                delete(PairCode).where(
                    (col(PairCode.device_id) == device_id) | (col(PairCode.expires_at) <= now)
                )
            )
            session.add(
                PairCode(
                    code_hash=hash_token(code),
                    device_id=device_id,
                    kind=kind,
                    expires_at=now + LIFETIME,
                )
            )
            session.commit()
        return f"{code[:4]}-{code[4:]}"

    def waits(self, code: str) -> bool:
        """True until the code is used or cancelled."""
        with Session(self.engine) as session:
            return session.get(PairCode, hash_token(clean_code(code))) is not None

    def cancel(self, code: str) -> None:
        self.use(code)

    def use(self, code: str) -> PairCode | None:
        """Take the code away and return what it was for, or None if it is wrong or too old."""
        key = hash_token(clean_code(code))
        with Session(self.engine, expire_on_commit=False) as session:
            found = session.get(PairCode, key)
            if found is None:
                return None
            session.expunge(found)
            # The delete decides, not the read: of two phones at once, only one gets the row.
            taken = session.exec(delete(PairCode).where(col(PairCode.code_hash) == key))
            session.commit()
        return found if taken.rowcount == 1 and not found.is_over(utc_now()) else None


class JoinRequest(BaseModel):
    code: Annotated[str, StringConstraints(min_length=1, max_length=20)] = Field(
        description="The one-time code from scripts/devices/pair_phone.py"
    )


class JoinResponse(BaseModel):
    device_id: str
    kind: str
    token: str = Field(description="Shown only now. The hub keeps only its hash.")


def join(store: Store, code: str) -> JoinResponse | None:
    wanted = PairCodes(store.engine).use(code)
    if wanted is None:
        return None
    again = store.get_device(wanted.device_id) is not None
    token = store.register_device(wanted.device_id, wanted.kind, replace=True)
    action = "device.repaired" if again else "device.registered"
    store.log("owner", action, wanted.device_id, detail=f"kind {wanted.kind}, by one-time code")
    return JoinResponse(device_id=wanted.device_id, kind=wanted.kind, token=token)


@router.post("/join", response_model=JoinResponse)
async def join_with_code(body: JoinRequest, request: Request) -> JoinResponse:
    """Swap a one-time code for a token. No other sign-in: the code is the proof."""
    joined = await asyncio.to_thread(join, request.app.state.store, body.code)
    if joined is None:  # 401, so the guard counts it as a wrong try
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This code is wrong, used or too old")
    return joined


@router.get("/join", response_class=HTMLResponse, include_in_schema=False)
def join_page() -> HTMLResponse:
    """What the phone's camera opens. The same page for everyone: it holds no secret."""
    return HTMLResponse(
        PAGE,
        headers={
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; "
            "script-src 'unsafe-inline'; frame-ancestors 'none'",
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "no-store",
        },
    )


PAGE = """<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect to Nexus</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: 18px;
         padding: 24px; box-sizing: border-box; text-align: center;
         font: 17px/1.45 system-ui, sans-serif;
         background: #05070b; color: #f4f6fa; }
  h1 { margin: 0; font-size: 30px; font-weight: 500; }
  p { margin: 0; color: #b9bec8; }
  a { display: block; padding: 18px; border-radius: 30px; background: #ffb45e; color: #1b0f02;
      font-weight: 600; font-size: 19px; text-decoration: none; }
  b { color: #f4f6fa; letter-spacing: .06em; }
</style>
<h1>Your laptop is ready</h1>
<p id="say">This link has no code. Run <b>Pair a phone</b> on the laptop again.</p>
<a id="open" hidden>Open Nexus</a>
<p id="help" hidden>Nothing opens? Install the Nexus app first. Or type this in the app:<br>
  <b id="hub"></b><br><b id="code"></b></p>
<script>
  const code = location.hash.slice(1).toUpperCase();
  if (/^[A-Z2-9]{4}-?[A-Z2-9]{4}$/.test(code)) {
    const get = (id) => document.getElementById(id);
    get("say").textContent = "One tap and this phone is connected.";
    const hub = encodeURIComponent(location.origin);
    get("open").href = "nexus://pairing?hub=" + hub + "&code=" + code;
    get("hub").textContent = location.host;
    get("code").textContent = code;
    get("open").hidden = get("help").hidden = false;
  }
</script>
</html>
"""

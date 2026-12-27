"""Pairing tokens and the owner key (NX-304, ADR-005).

Every device gets its own random token when it is paired. The hub stores only the token's
SHA-256 hash, so a stolen database file does not give away any token, and removing a device
from the database cancels its token on its own.

PAIRING_SECRET in .env is the **owner key**: whoever presents it may pair and remove devices
and read everything. It never leaves the hub laptop except in the owner's own requests.
"""

import hashlib
import hmac
import re
import secrets

from pydantic import SecretStr

from hub.devices.protocol import DEVICE_ID_PATTERN, RESERVED_DEVICE_IDS

MIN_SECRET_LENGTH = 32
TOKEN_BYTES = 32  # 256 random bits: guessing one is hopeless
_DEVICE_ID = re.compile(DEVICE_ID_PATTERN)


def secret_is_set(secret: SecretStr) -> bool:
    """False while PAIRING_SECRET is short or still the example value."""
    value = secret.get_secret_value()
    return len(value) >= MIN_SECRET_LENGTH and not value.startswith("change-me")


def is_valid_device_id(device_id: str) -> bool:
    return _DEVICE_ID.fullmatch(device_id) is not None and device_id not in RESERVED_DEVICE_IDS


def new_token() -> str:
    """A fresh random token, safe to put in a header or a .env file."""
    return secrets.token_urlsafe(TOKEN_BYTES)


def hash_token(token: str) -> str:
    """What the database keeps instead of the token.

    Plain SHA-256 is enough here. Slow hashes such as bcrypt protect short, human-made
    passwords from guessing; a 256-bit random token cannot be guessed in the first place.
    """
    return hashlib.sha256(token.encode()).hexdigest()


def token_matches(token: str, token_hash: str) -> bool:
    """True if `token` is the one whose hash was stored. Never raises."""
    # compare_digest takes the same time however many characters match, so response
    # times do not reveal how close a guess was. Bytes, because it refuses non-ASCII str.
    return hmac.compare_digest(hash_token(token).encode(), token_hash.encode())


def is_owner_key(secret: SecretStr, presented: str) -> bool:
    """True if `presented` is PAIRING_SECRET. Always False while the secret is not set."""
    if not secret_is_set(secret):
        return False
    return hmac.compare_digest(presented.encode(), secret.get_secret_value().encode())

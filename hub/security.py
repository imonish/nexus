"""Pairing tokens: how a device proves to the hub which device it is.

A device's token is an HMAC-SHA256 of its id, keyed with PAIRING_SECRET. Only the hub
knows the secret, so only the hub can make tokens, and it checks a token by making it
again. Every device gets its own token, so the Yoga's token cannot pass as the Legion.
Changing PAIRING_SECRET cancels all tokens at once. A token table in the database,
where one device can be removed on its own, can replace this later (see ADR-003).
"""

import hashlib
import hmac
import re

from pydantic import SecretStr

from hub.protocol import DEVICE_ID_PATTERN

MIN_SECRET_LENGTH = 32
_DEVICE_ID = re.compile(DEVICE_ID_PATTERN)


class PairingSecretMissing(RuntimeError):
    """PAIRING_SECRET is still the example value, or too short to be safe."""


def secret_is_set(secret: SecretStr) -> bool:
    value = secret.get_secret_value()
    return len(value) >= MIN_SECRET_LENGTH and not value.startswith("change-me")


def is_valid_device_id(device_id: str) -> bool:
    return _DEVICE_ID.fullmatch(device_id) is not None


def device_token(secret: SecretStr, device_id: str) -> str:
    """The pairing token for one device. Raises if the secret or the id is unusable."""
    if not secret_is_set(secret):
        raise PairingSecretMissing("PAIRING_SECRET is not set to a long random value")
    if not is_valid_device_id(device_id):
        raise ValueError(
            f"Invalid device id {device_id!r}: use 1-32 lowercase letters, digits or dashes"
        )
    message = f"nexus-device-token:v1:{device_id}".encode()
    return hmac.new(secret.get_secret_value().encode(), message, hashlib.sha256).hexdigest()


def verify_device_token(secret: SecretStr, device_id: str, token: str) -> bool:
    """True only for the right token of a valid device id. Never raises."""
    if not secret_is_set(secret) or not is_valid_device_id(device_id):
        return False
    # compare_digest takes the same time however many characters match, so an
    # attacker cannot find the token one character at a time by timing answers.
    # Bytes, because it refuses str with non-ASCII characters (headers can have them).
    return hmac.compare_digest(device_token(secret, device_id).encode(), token.encode())

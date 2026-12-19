"""Tests for hub/security.py: per-device pairing tokens."""

import pytest
from pydantic import SecretStr

from hub.security import (
    PairingSecretMissing,
    device_token,
    is_valid_device_id,
    secret_is_set,
    verify_device_token,
)

SECRET = SecretStr("s" * 40)


def test_each_device_gets_its_own_token_that_never_changes() -> None:
    assert device_token(SECRET, "yoga") == device_token(SECRET, "yoga")
    assert device_token(SECRET, "yoga") != device_token(SECRET, "legion")


def test_a_token_only_works_for_its_own_device() -> None:
    token = device_token(SECRET, "yoga")

    assert verify_device_token(SECRET, "yoga", token)
    assert not verify_device_token(SECRET, "legion", token)
    assert not verify_device_token(SecretStr("x" * 40), "yoga", token)  # a different hub
    assert not verify_device_token(SECRET, "yoga", "")


def test_strange_header_values_are_refused_without_crashing() -> None:
    assert not verify_device_token(SECRET, "yoga", "é" * 64)
    assert not verify_device_token(SECRET, "yoga\nlegion", device_token(SECRET, "yoga"))


@pytest.mark.parametrize("secret", ["", "short", "change-me", "change-me-to-a-long-random-string"])
def test_example_or_short_secrets_are_not_accepted(secret: str) -> None:
    assert not secret_is_set(SecretStr(secret))
    with pytest.raises(PairingSecretMissing):
        device_token(SecretStr(secret), "yoga")
    assert not verify_device_token(SecretStr(secret), "yoga", "anything")


@pytest.mark.parametrize(
    ("device_id", "valid"),
    [
        ("legion", True),
        ("yoga-2", True),
        ("phone", True),
        ("Yoga", False),
        ("-yoga", False),
        ("my laptop", False),
        ("", False),
        ("a" * 33, False),
        ("yoga\n", False),
    ],
)
def test_device_ids(device_id: str, valid: bool) -> None:
    assert is_valid_device_id(device_id) is valid

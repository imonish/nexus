"""Tests for hub/security/tokens.py: random device tokens and the owner key."""

import pytest
from pydantic import SecretStr

from hub.security.tokens import (
    hash_token,
    is_owner_key,
    is_valid_device_id,
    new_token,
    secret_is_set,
    token_matches,
)

SECRET = SecretStr("s" * 40)


def test_every_new_token_is_different_and_long() -> None:
    tokens = {new_token() for _ in range(100)}

    assert len(tokens) == 100
    assert all(len(token) >= 43 for token in tokens)  # 32 random bytes in base64


def test_only_the_hash_is_needed_to_check_a_token() -> None:
    token = new_token()
    stored = hash_token(token)

    assert stored != token
    assert len(stored) == 64  # SHA-256 in hex
    assert token_matches(token, stored)
    assert not token_matches(new_token(), stored)
    assert not token_matches("", stored)


def test_strange_header_values_are_refused_without_crashing() -> None:
    stored = hash_token(new_token())

    assert not token_matches("é" * 64, stored)
    assert not is_owner_key(SECRET, "é" * 64)


def test_the_owner_key_is_pairing_secret() -> None:
    assert is_owner_key(SECRET, "s" * 40)
    assert not is_owner_key(SECRET, "s" * 39)
    assert not is_owner_key(SECRET, "")


@pytest.mark.parametrize("secret", ["", "short", "change-me", "change-me-to-a-long-random-string"])
def test_example_or_short_secrets_never_sign_anyone_in(secret: str) -> None:
    assert not secret_is_set(SecretStr(secret))
    assert not is_owner_key(SecretStr(secret), secret)


@pytest.mark.parametrize(
    ("device_id", "valid"),
    [
        ("legion", True),
        ("yoga-2", True),
        ("phone-app", True),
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

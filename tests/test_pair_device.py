"""Tests for scripts/pair_device.py."""

import pytest
from pydantic import SecretStr

from hub.config import Settings
from hub.security import device_token
from scripts import pair_device

SECRET = SecretStr("s" * 40)


def use_secret(monkeypatch: pytest.MonkeyPatch, secret: SecretStr) -> None:
    settings = Settings(_env_file=None, pairing_secret=secret)
    monkeypatch.setattr(pair_device, "get_settings", lambda: settings)


def test_prints_the_env_lines_for_the_device(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    use_secret(monkeypatch, SECRET)

    assert pair_device.main(["Yoga"]) == 0

    out = capsys.readouterr().out
    assert "AGENT_DEVICE_ID=yoga" in out
    assert f"AGENT_TOKEN={device_token(SECRET, 'yoga')}" in out


def test_refuses_while_the_secret_is_the_example_value(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    use_secret(monkeypatch, SecretStr("change-me-to-a-long-random-string"))

    assert pair_device.main(["yoga"]) == 1

    captured = capsys.readouterr()
    assert "PAIRING_SECRET" in captured.err
    assert "AGENT_TOKEN" not in captured.out


def test_refuses_a_bad_device_name(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    use_secret(monkeypatch, SECRET)

    assert pair_device.main(["my laptop"]) == 1
    assert "Invalid device id" in capsys.readouterr().err

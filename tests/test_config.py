from pathlib import Path

import pytest
from pydantic import ValidationError

from hub.config import Settings


def test_env_vars_override_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HUB_PORT", "9000")
    monkeypatch.setenv("BRAIN_MODEL", "llama3.2:3b")
    monkeypatch.setenv("PAIRING_SECRET", "test-secret")

    settings = Settings(_env_file=None)

    assert settings.hub_port == 9000
    assert settings.brain_model == "llama3.2:3b"
    assert settings.pairing_secret.get_secret_value() == "test-secret"


def test_secret_is_hidden_when_printed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PAIRING_SECRET", "test-secret")

    settings = Settings(_env_file=None)

    assert "test-secret" not in repr(settings)


def test_piper_voice_path_expands_home(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PIPER_VOICE", "~/voices/test.onnx")

    settings = Settings(_env_file=None)

    assert settings.piper_voice == Path.home() / "voices" / "test.onnx"


def test_invalid_log_level_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LOG_LEVEL", "LOUD")

    with pytest.raises(ValidationError):
        Settings(_env_file=None)

"""Tests for agents/windows/config.py."""

import pytest
from pydantic import ValidationError

from agents.windows import config
from agents.windows.config import AgentSettings


def test_device_id_defaults_to_this_computers_name(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config.socket, "gethostname", lambda: "NOVA")

    assert AgentSettings(_env_file=None).device_id == "nova"


@pytest.mark.parametrize(
    ("hostname", "expected"),
    [("DESKTOP-4F2K", "desktop-4f2k"), ("My_PC.local", "my-pc-local"), ("___", "laptop")],
)
def test_odd_computer_names_become_valid_ids(
    monkeypatch: pytest.MonkeyPatch, hostname: str, expected: str
) -> None:
    monkeypatch.setattr(config.socket, "gethostname", lambda: hostname)

    assert config.default_device_id() == expected


def test_empty_values_in_env_mean_the_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config.socket, "gethostname", lambda: "NOVA")
    monkeypatch.setenv("AGENT_DEVICE_ID", "")  # as in .env.example
    monkeypatch.setenv("AGENT_TOKEN", "")

    settings = AgentSettings(_env_file=None)

    assert settings.device_id == "nova"
    assert settings.token.get_secret_value() == ""


def test_device_id_is_lowercased() -> None:
    assert AgentSettings(_env_file=None, device_id=" Yoga ").device_id == "yoga"


def test_device_id_with_spaces_is_refused() -> None:
    with pytest.raises(ValidationError):
        AgentSettings(_env_file=None, device_id="my laptop")


def test_hub_url_must_be_a_websocket_url() -> None:
    with pytest.raises(ValidationError):
        AgentSettings(_env_file=None, hub_url="http://legion:8000")


def test_token_never_shows_in_logs() -> None:
    settings = AgentSettings(_env_file=None, token="very-secret-token")

    assert "very-secret-token" not in repr(settings)
    assert "very-secret-token" not in str(settings.model_dump())

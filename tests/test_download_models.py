"""Tests for scripts/download_models.py. Nothing is downloaded."""

from collections.abc import Callable

import pytest

from hub.config import Settings
from scripts import download_models


def test_backups_and_wake_word_are_optional() -> None:
    steps = download_models.build_steps(Settings(_env_file=None))

    optional = {name for name, _action, is_optional in steps if is_optional}

    assert len(steps) == 9
    assert optional == {"openwakeword", "ollama qwen3:4b", "ollama moondream"}


def test_core_skips_optional_steps_and_reports_failures(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    ran: list[str] = []

    def step(name: str, error: Exception | None = None) -> Callable[[], str]:
        def action() -> str:
            ran.append(name)
            if error:
                raise error
            return "done"

        return action

    fake_steps = [
        ("brain", step("brain"), False),
        ("whisper", step("whisper", RuntimeError("no network")), False),
        ("backup", step("backup"), True),
    ]
    monkeypatch.setattr(download_models, "build_steps", lambda _settings: fake_steps)

    exit_code = download_models.main(["--core"])

    assert exit_code == 1
    assert ran == ["brain", "whisper"]
    assert "FAILED: RuntimeError: no network" in capsys.readouterr().err

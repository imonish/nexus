"""Tests for scripts/devices/pair_device.py."""

import pytest

from hub.devices.store import Store
from scripts.devices import pair_device


def token_in(out: str) -> str:
    return next(line for line in out.splitlines() if line.startswith("AGENT_TOKEN=")).split("=", 1)[
        1
    ]


def test_pairs_the_device_and_prints_its_env_lines(
    store: Store, capsys: pytest.CaptureFixture[str]
) -> None:
    assert pair_device.main(["Yoga"], store=store) == 0

    out = capsys.readouterr().out
    assert "AGENT_DEVICE_ID=yoga" in out
    assert store.authenticate("yoga", token_in(out)) is not None
    assert store.actions(limit=1)[0].action == "device.registered"


def test_pairing_again_needs_replace(store: Store, capsys: pytest.CaptureFixture[str]) -> None:
    pair_device.main(["yoga"], store=store)
    old = token_in(capsys.readouterr().out)

    assert pair_device.main(["yoga"], store=store) == 1
    assert "--replace" in capsys.readouterr().err

    assert pair_device.main(["yoga", "--replace"], store=store) == 0
    new = token_in(capsys.readouterr().out)
    assert store.authenticate("yoga", old) is None
    assert store.authenticate("yoga", new) is not None


def test_an_app_gets_a_bare_token(store: Store, capsys: pytest.CaptureFixture[str]) -> None:
    assert pair_device.main(["phone-app", "--kind", "app"], store=store) == 0

    out = capsys.readouterr().out
    assert "AGENT_TOKEN" not in out
    assert store.get_device("phone-app").kind == "app"  # type: ignore[union-attr]


def test_refuses_a_bad_device_name(store: Store, capsys: pytest.CaptureFixture[str]) -> None:
    assert pair_device.main(["my laptop"], store=store) == 1
    assert "Invalid device id" in capsys.readouterr().err
    assert store.list_devices() == []

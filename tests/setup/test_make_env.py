"""scripts/setup/make_env.py: a new computer gets its settings, and nobody sees the secrets."""

from pathlib import Path

import pytest

from hub.config import REPO_ROOT
from hub.devices.store import Store
from scripts.setup.make_env import device_name, fill, make_env, read


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    example = (REPO_ROOT / ".env.example").read_text(encoding="utf-8")
    (tmp_path / ".env.example").write_text(example, encoding="utf-8")
    return tmp_path


def test_a_new_computer_gets_a_secret_and_a_token_that_works(folder: Path, store: Store) -> None:
    done = make_env(folder, "ANNA-PC", store)

    text = (folder / ".env").read_text(encoding="utf-8")
    secret, token = read(text, "PAIRING_SECRET"), read(text, "AGENT_TOKEN")
    assert len(secret) >= 32 and "change-me" not in secret
    assert read(text, "AGENT_DEVICE_ID") == "anna-pc"
    assert store.authenticate("anna-pc", token) is not None
    assert done[-1] == "Paired this computer as 'anna-pc'"
    assert secret not in "".join(done) and token not in "".join(done)


def test_running_it_again_changes_nothing(folder: Path, store: Store) -> None:
    make_env(folder, "anna", store)
    before = (folder / ".env").read_text(encoding="utf-8")

    assert make_env(folder, "anna", store) == ["Nothing to do: .env is complete"]
    assert (folder / ".env").read_text(encoding="utf-8") == before


def test_it_keeps_what_the_owner_wrote(folder: Path, store: Store) -> None:
    mine = "PAIRING_SECRET=my-own-very-long-secret-for-this-test\nHUB_PORT=8100\n"
    (folder / ".env").write_text(mine, encoding="utf-8")

    make_env(folder, "anna", store)

    text = (folder / ".env").read_text(encoding="utf-8")
    assert text.startswith(mine)
    assert read(text, "AGENT_TOKEN")


def test_a_known_computer_without_a_token_gets_advice(folder: Path, store: Store) -> None:
    store.register_device("anna", "laptop")

    done = make_env(folder, "anna", store)

    assert "--replace" in done[-1]
    assert read((folder / ".env").read_text(encoding="utf-8"), "AGENT_TOKEN") == ""


@pytest.mark.parametrize(
    ("computer", "name"),
    [("LEGION", "legion"), ("Anna's PC", "anna-s-pc"), ("ñ", "laptop"), ("x" * 40, "x" * 32)],
)
def test_device_names(computer: str, name: str) -> None:
    assert device_name(computer) == name


def test_fill_keeps_a_value_with_a_backslash() -> None:
    assert fill("A=1\nB=2\n", "A", r"C:\new\1") == "A=C:\\new\\1\nB=2\n"

"""The container files and the windowless start. Docker itself is not needed for these checks."""

import logging
import re
from pathlib import Path

import pytest
import yaml

from hub import __main__ as start
from hub.config import REPO_ROOT, Settings

COMPOSE = yaml.safe_load((REPO_ROOT / "docker-compose.yml").read_text("utf-8"))
HUB = COMPOSE["services"]["hub"]


def default(value: str) -> str:
    """ "${NAME:-value}" -> "value": what Compose uses when .env says nothing."""
    return re.sub(r"\$\{\w+:?[-?]([^}]*)\}", r"\1", value)


def test_the_container_gets_settings_that_exist() -> None:
    given = {name.lower(): default(value) for name, value in HUB["environment"].items()}
    zone = given.pop("tz")
    assert set(given) <= set(Settings.model_fields)
    settings = Settings(_env_file=None, **given)
    assert zone and settings.nightly_at.hour == 2
    assert settings.ollama_url == "http://ollama:11434"
    subnet = COMPOSE["networks"]["nexus"]["ipam"]["config"][0]["subnet"]
    assert subnet in settings.allowed_networks


def test_only_this_computer_reaches_the_container() -> None:
    assert [default(port) for port in HUB["ports"]] == ["127.0.0.1:8000:8000"]
    assert "ports" not in COMPOSE["services"]["ollama"]
    assert "env_file" not in HUB  # it would hand over the agent's token too


def test_what_must_survive_is_on_a_volume() -> None:
    folders = [volume.split(":")[1] for volume in HUB["volumes"]]
    assert folders == ["/data", "/home/nexus"]
    for name in ("DATABASE_URL", "PHOTOS_FOLDER", "NOTES_INDEX"):
        assert "/data/" in HUB["environment"][name]


def test_the_image_holds_no_secrets_and_is_not_root() -> None:
    ignore = (REPO_ROOT / ".dockerignore").read_text("utf-8").splitlines()
    rules = [line for line in ignore if line and not line.startswith("#")]
    assert rules[0] == "*"
    wanted = [rule[1:] for rule in rules if rule.startswith("!")]
    assert not [rule for rule in wanted if ".env" in rule or rule in ("data", "logs")]
    for rule in wanted:
        assert list(REPO_ROOT.glob(rule)), f"{rule} does not exist"
    lines = (REPO_ROOT / "Dockerfile").read_text("utf-8").splitlines()
    assert lines.index("USER nexus") < lines.index('CMD ["python", "-m", "hub"]')


def test_start_without_a_window(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    given: dict = {}
    monkeypatch.setattr(start.uvicorn, "run", lambda app, **options: given.update(options, app=app))
    root = logging.getLogger()
    before = root.handlers[:]
    monkeypatch.setattr(root, "handlers", [])
    log = tmp_path / "logs" / "hub.log"
    assert start.main(["--port", "8123", "--log-file", str(log)]) == 0
    logging.getLogger("uvicorn.error").warning("a line for the log")
    root.handlers[0].close()
    root.handlers = before
    assert "a line for the log" in log.read_text("utf-8")
    assert (given["app"], given["port"], given["log_config"]) == ("hub.main:app", 8123, None)
    assert given["proxy_headers"] is False


@pytest.mark.parametrize("name", ["install_hub_task.ps1", "install_agent_task.ps1"])
def test_windows_brings_it_back_after_a_crash(name: str) -> None:
    script = (REPO_ROOT / "scripts" / "setup" / name).read_text("utf-8-sig")
    assert "-RepetitionInterval (New-TimeSpan -Minutes 1)" in script
    assert "-MultipleInstances IgnoreNew" in script  # never two at the same time
    assert "-Trigger $Triggers" in script

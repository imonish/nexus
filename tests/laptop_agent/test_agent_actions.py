"""Tests for agents/windows/actions.py: what the agent does with the hub's commands.

The kill tests close a real process: a Python that this test starts and that only sleeps.
"""

import os
import subprocess
import sys
from collections.abc import Iterator

import psutil
import pytest
from pydantic import ValidationError

from agents.windows.actions import ActionRunner
from agents.windows.config import AgentSettings, parse_apps
from hub.devices.protocol import KillProcessCommand, ListProcessesCommand, OpenAppCommand

PYTHON_NAME = psutil.Process().name()  # python.exe on Windows


@pytest.fixture
def sleeper() -> Iterator[subprocess.Popen]:
    process = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    yield process
    process.kill()
    process.wait()


@pytest.fixture
def opened() -> list[str]:
    return []


@pytest.fixture
def runner(opened: list[str]) -> ActionRunner:
    return ActionRunner({"notepad": "notepad.exe"}, launcher=opened.append)


def kill(pid: int, name: str) -> KillProcessCommand:
    return KillProcessCommand(id="c1", pid=pid, name=name)


def test_closes_a_running_process(runner: ActionRunner, sleeper: subprocess.Popen) -> None:
    result = runner.run(kill(sleeper.pid, PYTHON_NAME))

    assert result.ok, result.message
    assert result.message == f"Closed {PYTHON_NAME} (PID {sleeper.pid})"
    assert sleeper.wait(5) is not None


def test_names_are_compared_without_case(runner: ActionRunner, sleeper: subprocess.Popen) -> None:
    assert runner.run(kill(sleeper.pid, PYTHON_NAME.upper())).ok


def test_refuses_when_the_pid_now_belongs_to_another_program(
    runner: ActionRunner, sleeper: subprocess.Popen
) -> None:
    result = runner.run(kill(sleeper.pid, "notepad.exe"))

    assert not result.ok
    assert "refresh the list" in result.message
    assert sleeper.poll() is None  # still running


def test_never_closes_system_processes_or_itself(runner: ActionRunner) -> None:
    system = runner.run(kill(700, "csrss.exe"))
    itself = runner.run(kill(os.getpid(), PYTHON_NAME))

    assert not system.ok and "system process" in system.message
    assert not itself.ok and "agent itself" in itself.message


def test_a_process_that_is_gone(runner: ActionRunner, sleeper: subprocess.Popen) -> None:
    sleeper.kill()
    sleeper.wait()

    result = runner.run(kill(sleeper.pid, PYTHON_NAME))

    assert not result.ok
    assert "not running" in result.message


def test_lists_every_process_including_this_one(runner: ActionRunner) -> None:
    result = runner.run(ListProcessesCommand(id="c2"))

    assert result.ok and result.processes is not None
    assert len(result.processes) > 20
    assert any(p.pid == os.getpid() for p in result.processes)


def test_opens_only_apps_on_its_list(runner: ActionRunner, opened: list[str]) -> None:
    allowed = runner.run(OpenAppCommand(id="c3", app="notepad"))
    refused = runner.run(OpenAppCommand(id="c4", app="cmd"))

    assert allowed.ok and allowed.message == "Opened notepad"
    assert not refused.ok and "not in AGENT_APPS" in refused.message
    assert opened == ["notepad.exe"]  # cmd was never started


def test_a_program_that_will_not_start(opened: list[str]) -> None:
    def broken(_target: str) -> None:
        raise FileNotFoundError(2, "The system cannot find the file specified")

    result = ActionRunner({"ghost": "ghost.exe"}, launcher=broken).run(
        OpenAppCommand(id="c5", app="ghost")
    )

    assert not result.ok
    assert result.message == "Could not open ghost: The system cannot find the file specified"


def test_a_bug_becomes_a_failed_result_not_a_crash() -> None:
    def buggy(_target: str) -> None:
        raise ZeroDivisionError

    result = ActionRunner({"x": "x.exe"}, launcher=buggy).run(OpenAppCommand(id="c6", app="x"))

    assert (result.id, result.ok) == ("c6", False)
    assert "ZeroDivisionError" in result.message


def test_app_list_setting() -> None:
    assert parse_apps("notepad=notepad.exe; Chrome = C:\\Program Files\\chrome.exe ;") == {
        "notepad": "notepad.exe",
        "chrome": "C:\\Program Files\\chrome.exe",
    }
    assert AgentSettings(_env_file=None).app_targets == {
        "notepad": "notepad.exe",
        "calculator": "calc.exe",
    }
    assert AgentSettings(_env_file=None, apps="").app_targets == {}


@pytest.mark.parametrize("value", ["notepad", "my app=x.exe", "notepad="])
def test_bad_app_lists_are_refused(value: str) -> None:
    with pytest.raises(ValidationError):
        AgentSettings(_env_file=None, apps=value)

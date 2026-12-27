"""What the laptop agent does when the hub sends a command (NX-401, NX-402).

Safety rules, checked here on the laptop even though the hub checks too (if the hub were
ever tricked, the laptop still says no):
- it never closes a Windows system process (PROTECTED_PROCESSES) or the agent itself;
- it closes a PID only if that PID still has the name the owner saw, because Windows
  reuses PIDs and the owner's list may be a minute old;
- it opens only apps named in this laptop's own AGENT_APPS list. The hub sends a name,
  never a path or a command line, so nobody can run arbitrary programs through Nexus.
"""

import logging
import os
import subprocess
import sys
from collections.abc import Callable, Mapping

import psutil

from agents.windows.collector import PROCESS_FIELDS, busiest_processes
from hub.devices.protocol import (
    PROTECTED_PROCESSES,
    AgentCommand,
    CommandResult,
    KillProcessCommand,
    ListProcessesCommand,
    OpenAppCommand,
)

logger = logging.getLogger("nexus.agent.actions")

CLOSE_WAIT_SECONDS = 5


def start_program(target: str) -> None:
    """Open a program or file the way a double-click would. No shell, no arguments."""
    if sys.platform == "win32":
        os.startfile(target)  # noqa: S606 - target comes only from this laptop's AGENT_APPS
    else:  # for tests on other systems
        subprocess.Popen([target], start_new_session=True)  # noqa: S603


class ActionRunner:
    def __init__(
        self,
        apps: Mapping[str, str],
        launcher: Callable[[str], None] = start_program,
    ) -> None:
        self.apps = dict(apps)
        self.launcher = launcher
        self.cpu_count = psutil.cpu_count() or 1
        # The agent itself, and whatever started it (run_agent.ps1 or the startup task).
        self.own_pids = {os.getpid(), os.getppid()}

    def run(self, command: AgentCommand) -> CommandResult:
        """Do one command. Never raises: every problem becomes a failed result."""
        try:
            if isinstance(command, ListProcessesCommand):
                return self.list_processes(command)
            if isinstance(command, KillProcessCommand):
                return self.kill_process(command)
            if isinstance(command, OpenAppCommand):
                return self.open_app(command)
            # e.g. "ring", which is for phones: the hub should never send it to a laptop.
            return fail(command.id, f"A laptop cannot do {command.action!r}")
        except Exception as exc:  # a bug must not kill the agent's connection
            logger.exception("Command %s failed", command.action)
            return fail(command.id, f"Unexpected error in the agent: {type(exc).__name__}")

    def list_processes(self, command: ListProcessesCommand) -> CommandResult:
        rows = [process.info for process in psutil.process_iter(PROCESS_FIELDS, ad_value=None)]
        _, processes = busiest_processes(rows, self.cpu_count, limit=len(rows))
        return CommandResult(id=command.id, ok=True, processes=processes)

    def kill_process(self, command: KillProcessCommand) -> CommandResult:
        wanted = f"{command.name} (PID {command.pid})"
        if command.name.lower() in PROTECTED_PROCESSES:
            return fail(command.id, f"Refused: {command.name} is a Windows system process")
        if command.pid in self.own_pids:
            return fail(command.id, "Refused: that is the Nexus agent itself")
        try:
            process = psutil.Process(command.pid)
            name = process.name()
            if name.lower() != command.name.lower():
                return fail(
                    command.id,
                    f"Refused: PID {command.pid} is now {name}, not {command.name}; "
                    "refresh the list",
                )
            if name.lower() in PROTECTED_PROCESSES:
                return fail(command.id, f"Refused: {name} is a Windows system process")
            # On Windows this ends the process at once, like Task Manager's "End task".
            process.terminate()
            process.wait(timeout=CLOSE_WAIT_SECONDS)
        except psutil.NoSuchProcess:
            return fail(command.id, f"{wanted} is not running (it may have closed already)")
        except psutil.AccessDenied:
            return fail(
                command.id,
                f"Windows did not allow closing {wanted}: it runs as administrator or system",
            )
        except psutil.TimeoutExpired:
            return fail(command.id, f"{wanted} did not close within {CLOSE_WAIT_SECONDS} s")
        logger.info("Closed %s", wanted)
        return CommandResult(id=command.id, ok=True, message=f"Closed {wanted}")

    def open_app(self, command: OpenAppCommand) -> CommandResult:
        target = self.apps.get(command.app)
        if target is None:
            allowed = ", ".join(sorted(self.apps)) or "none"
            return fail(
                command.id,
                f"{command.app!r} is not in AGENT_APPS on this laptop (allowed: {allowed})",
            )
        try:
            # The owner may write %LOCALAPPDATA% in AGENT_APPS instead of a path with a name in it.
            self.launcher(os.path.expandvars(target))
        except OSError as exc:
            return fail(command.id, f"Could not open {command.app}: {exc.strerror or exc}")
        logger.info("Opened %s", command.app)
        return CommandResult(id=command.id, ok=True, message=f"Opened {command.app}")


def fail(command_id: str, message: str) -> CommandResult:
    logger.warning("Command refused or failed: %s", message)
    return CommandResult(id=command_id, ok=False, message=message)

"""Tests for agents/windows/agent.py against a real WebSocket server on this computer.

NX-203: the agent sends signed status reports. NX-204: it reconnects when the hub
drops the connection or is offline, and stops when the hub refuses its token.
"""

import asyncio
import contextlib
import itertools
import logging
import socket
import time
from http import HTTPStatus

import pytest
from websockets.asyncio.server import Server, ServerConnection, serve
from websockets.exceptions import InvalidStatus
from websockets.http11 import Request, Response

from agents.windows.agent import hide_handshake_headers, reconnect_delays, run, setup_logging
from agents.windows.config import AgentSettings
from hub.devices.protocol import (
    AGENT_MESSAGE_ADAPTER,
    DEVICE_HEADER,
    AgentCommand,
    CommandResult,
    OpenAppCommand,
    StatusReport,
)

TOKEN = "t" * 64


class FakeCollector:
    def __init__(self, report: StatusReport) -> None:
        self.report = report

    def collect(self) -> StatusReport:
        return self.report


class SlowCollector(FakeCollector):
    def collect(self) -> StatusReport:
        time.sleep(0.2)  # like reading ~260 processes on a busy laptop
        return self.report


def settings_for(port: int, interval: float = 0.05) -> AgentSettings:
    return AgentSettings(
        _env_file=None,
        hub_url=f"ws://127.0.0.1:{port}",
        device_id="test-laptop",
        token=TOKEN,
        interval_seconds=interval,
        reconnect_min_seconds=0.05,
        reconnect_max_seconds=0.2,
    )


def port_of(server: Server) -> int:
    return server.sockets[0].getsockname()[1]


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


async def stop(task: asyncio.Task) -> None:
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task


def test_reconnect_waits_double_up_to_the_maximum() -> None:
    settings = AgentSettings(_env_file=None, reconnect_min_seconds=1, reconnect_max_seconds=30)

    delays = list(itertools.islice(reconnect_delays(settings)(), 9))

    assert 0 <= delays[0] <= 1  # a random part of the first wait, so agents don't retry in step
    assert delays[1:] == [1, 2, 4, 8, 16, 30, 30, 30]


def test_agent_sends_signed_status_reports(report: StatusReport) -> None:
    async def scenario() -> list[tuple[object, str]]:
        received: asyncio.Queue = asyncio.Queue()

        async def hub(connection: ServerConnection) -> None:
            async for message in connection:
                received.put_nowait((connection.request.headers, message))

        async with serve(hub, "127.0.0.1", 0) as server:
            agent = asyncio.create_task(run(settings_for(port_of(server)), FakeCollector(report)))
            messages = [await asyncio.wait_for(received.get(), 5) for _ in range(2)]
            await stop(agent)
        return messages

    (headers, first), (_, second) = asyncio.run(scenario())

    assert headers["Authorization"] == f"Bearer {TOKEN}"
    assert headers[DEVICE_HEADER] == "test-laptop"
    assert StatusReport.model_validate_json(first) == report
    assert StatusReport.model_validate_json(second) == report  # and it keeps reporting


def test_reports_start_every_interval_even_when_reading_is_slow(report: StatusReport) -> None:
    async def scenario() -> list[float]:
        arrivals: asyncio.Queue = asyncio.Queue()

        async def hub(connection: ServerConnection) -> None:
            async for _ in connection:
                arrivals.put_nowait(time.perf_counter())

        async with serve(hub, "127.0.0.1", 0) as server:
            settings = settings_for(port_of(server), interval=0.4)
            agent = asyncio.create_task(run(settings, SlowCollector(report)))
            arrived = [await asyncio.wait_for(arrivals.get(), 5) for _ in range(3)]
            await stop(agent)
        return arrived

    gaps = [later - earlier for earlier, later in itertools.pairwise(asyncio.run(scenario()))]

    # 0.4 s from start to start. Resting 0.4 s after each 0.2 s reading would give 0.6 s.
    assert all(0.3 < gap < 0.5 for gap in gaps), gaps


def test_debug_logs_never_show_the_token(
    report: StatusReport, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)

    async def connect_once() -> None:
        arrived = asyncio.Event()

        async def hub(connection: ServerConnection) -> None:
            await connection.recv()
            arrived.set()
            await connection.wait_closed()

        async with serve(hub, "127.0.0.1", 0) as server:
            agent = asyncio.create_task(run(settings_for(port_of(server)), FakeCollector(report)))
            await asyncio.wait_for(arrived.wait(), 5)
            await stop(agent)

    def agent_logs_show_token() -> bool:
        return any(
            TOKEN in record.getMessage()
            for record in caplog.records
            if record.name.startswith("websockets.client")
        )

    asyncio.run(connect_once())
    assert agent_logs_show_token()  # the risk is real: websockets logs headers at DEBUG

    caplog.clear()
    try:
        hide_handshake_headers()
        asyncio.run(connect_once())
    finally:
        logging.getLogger("websockets").setLevel(logging.NOTSET)
    assert not agent_logs_show_token()
    assert "Connected to" in caplog.text  # the agent's own DEBUG/INFO logs still show


def test_agent_reconnects_when_the_hub_drops_the_connection(report: StatusReport) -> None:
    async def scenario() -> int:
        connections = 0
        back = asyncio.Event()

        async def hub(connection: ServerConnection) -> None:
            nonlocal connections
            connections += 1
            await connection.recv()
            if connections == 1:
                await connection.close()  # the hub goes away in the middle of a session
            else:
                back.set()
                await connection.wait_closed()

        async with serve(hub, "127.0.0.1", 0) as server:
            agent = asyncio.create_task(run(settings_for(port_of(server)), FakeCollector(report)))
            await asyncio.wait_for(back.wait(), 5)
            await stop(agent)
        return connections

    assert asyncio.run(scenario()) == 2


def test_agent_waits_for_an_offline_hub(
    report: StatusReport, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="websockets.client")

    async def scenario() -> None:
        port = free_port()  # nothing listens on this port yet: the hub is "offline"
        agent = asyncio.create_task(run(settings_for(port), FakeCollector(report)))

        async def failed_once() -> None:
            while "reconnecting" not in caplog.text:
                await asyncio.sleep(0.05)

        await asyncio.wait_for(failed_once(), 15)  # Windows takes ~2 s to refuse a connection
        assert not agent.done()  # still trying, not crashed

        arrived = asyncio.Event()

        async def hub(connection: ServerConnection) -> None:
            await connection.recv()
            arrived.set()
            await connection.wait_closed()

        async with serve(hub, "127.0.0.1", port):  # the hub comes back on the same port
            await asyncio.wait_for(arrived.wait(), 15)
            await stop(agent)

    asyncio.run(scenario())


def test_agent_stops_when_the_hub_refuses_its_token(report: StatusReport) -> None:
    async def scenario() -> None:
        def refuse(connection: ServerConnection, request: Request) -> Response:
            return connection.respond(HTTPStatus.FORBIDDEN, "wrong pairing token\n")

        async def hub(connection: ServerConnection) -> None:  # never reached
            await connection.close()

        async with serve(hub, "127.0.0.1", 0, process_request=refuse) as server:
            await asyncio.wait_for(run(settings_for(port_of(server)), FakeCollector(report)), 5)

    with pytest.raises(InvalidStatus) as refused:
        asyncio.run(scenario())

    assert refused.value.response.status_code == 403


class FakeRunner:
    def run(self, command: AgentCommand) -> CommandResult:
        return CommandResult(id=command.id, ok=True, message=f"did {command.action}")


def test_agent_answers_commands_while_it_keeps_reporting(report: StatusReport) -> None:
    async def scenario() -> tuple[CommandResult, int]:
        answers: asyncio.Queue = asyncio.Queue()
        statuses = 0

        async def hub(connection: ServerConnection) -> None:
            nonlocal statuses
            await connection.send('{"type": "command", "id": "bad"}')  # ignored, not fatal
            await connection.send(OpenAppCommand(id="c1", app="notepad").model_dump_json())
            async for message in connection:
                parsed = AGENT_MESSAGE_ADAPTER.validate_json(message)
                if isinstance(parsed, CommandResult):
                    answers.put_nowait(parsed)
                else:
                    statuses += 1

        async with serve(hub, "127.0.0.1", 0) as server:
            agent = asyncio.create_task(
                run(settings_for(port_of(server)), FakeCollector(report), FakeRunner())
            )
            result = await asyncio.wait_for(answers.get(), 5)
            await asyncio.sleep(0.2)
            await stop(agent)
        return result, statuses

    result, statuses = asyncio.run(scenario())

    assert (result.id, result.ok, result.message) == ("c1", True, "did open_app")
    assert statuses >= 2


def test_the_log_can_go_to_a_file(tmp_path) -> None:  # noqa: ANN001
    root = logging.getLogger()
    saved_handlers, saved_level = root.handlers[:], root.level
    log_file = tmp_path / "logs" / "agent.log"
    try:
        setup_logging("INFO", log_file)
        logging.getLogger("nexus.agent").info("hello from the startup task")
        for handler in root.handlers:
            handler.flush()
            handler.close()
    finally:
        root.handlers[:] = saved_handlers
        root.setLevel(saved_level)

    assert "hello from the startup task" in log_file.read_text(encoding="utf-8")

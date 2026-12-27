"""Tests for the hub's front door (NX-903, NX-904): who may knock, how often and how much."""

import asyncio
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.routing import APIRoute, APIWebSocketRoute
from fastapi.testclient import TestClient
from pydantic import ValidationError
from starlette.routing import BaseRoute
from starlette.websockets import WebSocketDisconnect

from hub.main import MAX_BODY_BYTES, create_app
from hub.security import auth
from hub.security.guard import RateLimiter
from tests.helpers import OWNER, hub_client, hub_settings, pair, wait_until

OPEN_TO_ALL = {"/health"}  # says only that the hub runs; the app needs it before pairing


# ---- nobody gets in without a token --------------------------------------------------


def all_routes(routes: list[BaseRoute]) -> Iterator[BaseRoute]:
    for route in routes:
        router = getattr(route, "original_router", None)  # what include_router() leaves
        if router is None:
            yield route
        else:
            yield from all_routes(router.routes)


@pytest.fixture
def patient(tmp_path: Path) -> Iterator[TestClient]:
    """There are more routes than wrong tokens allowed per minute (that limit has its own test)."""
    settings = hub_settings(tmp_path, wrong_tokens_per_minute=1_000)
    with hub_client(create_app(settings)) as test_client:
        yield test_client


def test_every_route_wants_a_token(patient: TestClient) -> None:
    """Walks through all routes, so a new one without a check fails here."""
    client, checked = patient, 0
    for route in all_routes(client.app.routes):
        path = getattr(route, "path", "").replace("{device_id}", "yoga")
        path = path.replace("{action_id}", "abc").replace("{reply_id}", "abc")
        path = path.replace("{item_id}", "0" * 32).replace("{routine_id}", "0" * 32)
        path = path.replace("{day}", "2026-12-23")
        if isinstance(route, APIRoute) and path not in OPEN_TO_ALL:
            for method in route.methods:
                if (method, path) == ("GET", "/join"):
                    continue  # the page behind the QR code; it holds no secret (test_joining.py)
                answer = client.request(method, path, json=example_body(path, method))
                assert answer.status_code == 401, f"{method} {path}: {answer.status_code}"
                checked += 1
        elif isinstance(route, APIWebSocketRoute):
            with pytest.raises(WebSocketDisconnect), client.websocket_connect(path):
                pass
            checked += 1
    assert checked >= 37


def example_body(path: str, method: str) -> dict | None:
    """A valid body, or FastAPI would complain about that first."""
    routine = {"title": "Gym", "time": "18:30", "days": [1]}
    if method == "PUT":
        return {"hours": 7.5} if path.startswith("/sleep") else routine
    if method != "POST":
        return None
    return {
        "/join": {"code": "AAAA-AAAA"},  # a wrong one: its answer must be 401 too
        "/routines": routine,
        f"/checkins/{'0' * 32}_2026-12-23": {"answer": "yes"},
        "/places/events": {"place": "home", "event": "left", "at": "2026-12-23T08:00:00Z"},
        "/devices": {"device_id": "x"},
        "/devices/yoga/actions": {"action": "open_app", "app": "notepad"},
        "/assistant/message": {"text": "hello"},
        "/notes": {"text": "hello"},
        "/agent/report": {"type": "phone_status", "collected_at": "2026-12-22T10:00:00Z"},
    }.get(path)


# ---- only this laptop and Tailscale ----------------------------------------------------


@pytest.mark.parametrize("address", ["127.0.0.1", "100.101.102.103", "fd7a:115c:a1e0::1", "::1"])
def test_this_laptop_and_tailscale_get_in(tmp_path: Path, address: str) -> None:
    app = create_app(hub_settings(tmp_path))
    with TestClient(app, client=(address, 5000)) as client:
        assert client.get("/health").status_code == 200


@pytest.mark.parametrize("address", ["192.168.1.20", "10.0.0.5", "8.8.8.8", "100.128.0.1", "x"])
def test_the_home_network_and_the_internet_do_not(tmp_path: Path, address: str) -> None:
    app = create_app(hub_settings(tmp_path))
    with TestClient(app, client=(address, 5000)) as client:
        # Not even with the right key, and not even to see that the hub runs.
        assert client.get("/devices", headers=OWNER).status_code == 403
        assert client.get("/health").status_code == 403
        with (
            pytest.raises(WebSocketDisconnect),
            client.websocket_connect("/ws/live", headers=OWNER),
        ):
            pass


def test_a_header_cannot_claim_another_address(tmp_path: Path) -> None:
    app = create_app(hub_settings(tmp_path))
    with TestClient(app, client=("192.168.1.20", 5000)) as client:
        lie = {"X-Forwarded-For": "127.0.0.1", **OWNER}
        assert client.get("/devices", headers=lie).status_code == 403


def test_allowed_networks_must_make_sense(tmp_path: Path) -> None:
    for wrong in ("", "home", "300.1.1.1/8"):
        with pytest.raises(ValidationError):
            hub_settings(tmp_path, allowed_networks=wrong)


# ---- how often -------------------------------------------------------------------------


def test_the_limiter_forgets_after_a_minute() -> None:
    now = [0.0]
    limiter = RateLimiter(2, clock=lambda: now[0])
    assert [limiter.hit("a"), limiter.hit("a")] == [0, 0]
    now[0] = 10
    assert limiter.hit("a") == 50  # seconds until the first hit is a minute old
    assert limiter.hit("b") == 0  # everyone has their own
    now[0] = 60.5
    assert limiter.hit("a") == 0


def test_too_many_requests_get_429(tmp_path: Path) -> None:
    with hub_client(create_app(hub_settings(tmp_path, rate_limit_per_minute=3))) as client:
        assert [client.get("/health").status_code for _ in range(4)] == [200, 200, 200, 429]
        answer = client.get("/devices", headers=OWNER)
    assert answer.status_code == 429
    assert 1 <= int(answer.headers["retry-after"]) <= 60
    assert answer.json()["detail"].startswith("Too many requests. Try again in ")


def test_the_assistant_has_its_own_smaller_limit(tmp_path: Path) -> None:
    settings = hub_settings(tmp_path, assistant_limit_per_minute=2)
    with hub_client(create_app(settings)) as client:
        codes = [client.post("/assistant/message", json={"text": ""}) for _ in range(3)]
        assert [c.status_code for c in codes] == [401, 401, 429]
        assert client.get("/devices", headers=OWNER).status_code == 200  # the rest still works


def test_guessing_tokens_is_slowed_down(tmp_path: Path) -> None:
    with hub_client(create_app(hub_settings(tmp_path, wrong_tokens_per_minute=3))) as client:
        for _ in range(2):
            wrong = {"Authorization": "Bearer guess"}
            assert client.get("/devices", headers=wrong).status_code == 401
        with pytest.raises(WebSocketDisconnect), client.websocket_connect("/ws/agent"):
            pass
        assert client.get("/devices", headers=OWNER).status_code == 429


def test_an_agent_that_floods_is_cut_off(tmp_path: Path) -> None:
    with hub_client(create_app(hub_settings(tmp_path, rate_limit_per_minute=5))) as client:
        yoga = pair(client, "yoga")
        with client.websocket_connect("/ws/agent", headers=yoga) as agent:
            for _ in range(6):
                agent.send_text("{}")
            with pytest.raises(WebSocketDisconnect) as closed:
                agent.receive_text()
    assert closed.value.code == 1008


# ---- how much --------------------------------------------------------------------------


def test_big_requests_are_refused_before_they_are_read(client: TestClient) -> None:
    answer = client.post("/devices", content=b"x" * (MAX_BODY_BYTES + 1), headers=OWNER)
    assert answer.status_code == 413
    stranger = client.post("/devices", content=b"x" * (MAX_BODY_BYTES + 1))
    assert stranger.status_code == 413
    pieces = iter([b"x" * MAX_BODY_BYTES, b"x"])  # sent in pieces, without saying the size
    assert client.post("/devices", content=pieces, headers=OWNER).status_code == 413


def test_unknown_fields_are_refused(client: TestClient) -> None:
    pair(client, "yoga")
    typo = {"device_id": "yoga", "replce": True}
    assert client.post("/devices", json=typo, headers=OWNER).status_code == 422
    extra = {"action": "open_app", "app": "notepad", "path": "C:\\evil.exe"}
    assert client.post("/devices/yoga/actions", json=extra, headers=OWNER).status_code == 422


def test_nobody_can_be_called_owner(client: TestClient) -> None:
    """A waiting action belongs to the name that asked for it."""
    answer = client.post("/devices", json={"device_id": "owner", "kind": "app"}, headers=OWNER)
    assert answer.status_code == 422


# ---- a cancelled token also closes what it opened ----------------------------------------


@pytest.mark.parametrize(("path", "kind"), [("/ws/live", "app"), ("/ws/agent", "laptop")])
def test_a_removed_device_is_disconnected(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, path: str, kind: str
) -> None:
    monkeypatch.setattr(auth, "RECHECK_SECONDS", 0.02)
    headers = pair(client, "tablet", kind=kind)
    with client.websocket_connect(path, headers=headers) as socket:
        if path == "/ws/live":
            assert socket.receive_json()["type"] == "snapshot"
        # As pair_device.py --replace does it: in the database, without telling the hub.
        client.app.state.store.register_device("tablet", kind, replace=True)
        with pytest.raises(WebSocketDisconnect) as closed:
            while True:
                socket.receive_text()
    assert closed.value.code == 1008
    wait_until(lambda: not client.app.state.presence.is_online("tablet"))


def test_the_check_leaves_a_good_connection_alone(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(auth, "RECHECK_SECONDS", 0.01)
    yoga = pair(client, "yoga")
    with client.websocket_connect("/ws/agent", headers=yoga):
        asyncio.run(asyncio.sleep(0.1))
        assert client.app.state.presence.is_online("yoga")

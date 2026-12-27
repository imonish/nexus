"""Tests for scenes (NX-901): "I'm home" opens the work apps and the music."""

import json
from collections.abc import Callable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from hub.devices.scenes import SceneStep, in_words, parse_scenes
from hub.main import create_app
from hub.spotify import SpotifyError
from tests.helpers import OWNER, hub_client, hub_settings, pair, wait_until

HOME = {"action": "run_scene", "scene": "home"}


class PretendSpotify:
    def __init__(self, problem: str = "") -> None:
        self.problem = problem
        self.asked: list[str] = []

    async def play(self, words: str = "") -> str:
        self.asked.append(words)
        if self.problem:
            raise SpotifyError(self.problem)
        return "Playing music on LEGION"

    async def pause(self) -> str:
        return "Paused the music"

    async def close(self) -> None: ...


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    settings = hub_settings(
        tmp_path, scenes="home=vscode,chrome,music:lofi beats;focus=music-off,vscode"
    )
    with hub_client(create_app(settings)) as test_client:
        test_client.app.state.spotify = PretendSpotify()
        yield test_client


@pytest.fixture
def background() -> Iterator[Callable[..., Future]]:
    with ThreadPoolExecutor(max_workers=1) as pool:
        yield pool.submit


def run_scene(
    client: TestClient,
    background: Callable[..., Future],
    scene: str = "home",
    commands: int = 2,
    refuse: tuple[str, ...] = (),
) -> tuple[dict[str, Any], list[str]]:
    """Run a scene on a pretend laptop that expects this many commands. Returns the hub's
    answer and the apps the laptop opened."""
    legion = pair(client, "legion")
    opened: list[str] = []
    with client.websocket_connect("/ws/agent", headers=legion) as agent:
        wait_until(lambda: client.app.state.commands.is_connected("legion"))
        body = {"action": "run_scene", "scene": scene}
        waiting = background(client.post, "/devices/legion/actions", json=body, headers=OWNER)
        for _ in range(commands):
            command = agent.receive_json()
            ok = command["app"] not in refuse
            opened += [command["app"]] if ok else []
            message = f"Opened {command['app']}" if ok else "not in AGENT_APPS on this laptop"
            result = {"type": "result", "id": command["id"], "ok": ok, "message": message}
            agent.send_text(json.dumps(result))
        return waiting.result(5).json(), opened


def test_reads_the_scenes_from_the_settings() -> None:
    assert parse_scenes("Home=vscode, music ;focus=music-off,music:lofi beats;") == {
        "home": [
            SceneStep(action="open_app", value="vscode"),
            SceneStep(action="play_music"),
        ],
        "focus": [
            SceneStep(action="pause_music"),
            SceneStep(action="play_music", value="lofi beats"),
        ],
    }
    assert parse_scenes("") == {}
    assert in_words(["a"]) == "a"
    assert in_words(["a", "b", "c"]) == "a, b and c"


@pytest.mark.parametrize(
    "wrong",
    ["home", "home=", "ho me=vscode", "home=C:\\evil.exe", "home=" + ",".join(["a"] * 11)],
)
def test_a_scene_can_only_name_apps_and_music(tmp_path: Path, wrong: str) -> None:
    with pytest.raises(ValidationError):
        hub_settings(tmp_path, scenes=wrong)


def test_home_opens_the_apps_and_the_music(
    client: TestClient, background: Callable[..., Future]
) -> None:
    body, opened = run_scene(client, background)
    assert body["state"] == "done"  # at once: nothing in it needs the PIN
    assert body["summary"] == "Run the home scene on legion"
    assert body["message"] == "Opened vscode and chrome. Playing music on LEGION"
    assert opened == ["vscode", "chrome"]
    assert client.app.state.spotify.asked == ["lofi beats"]
    newest = client.get("/actions", headers=OWNER).json()
    assert any(e["action"] == "action.run_scene" and e["result"] == "ok" for e in newest)


def test_without_a_spotify_connection_it_opens_the_app(
    client: TestClient, background: Callable[..., Future]
) -> None:
    client.app.state.spotify = PretendSpotify("Spotify is not connected to Nexus yet")
    body, opened = run_scene(client, background, commands=3)
    assert body["state"] == "done"
    assert opened == ["vscode", "chrome", "spotify"]
    assert body["message"] == (
        "Opened vscode, chrome and spotify. Press play there to start the music"
    )


def test_a_step_that_fails_is_said_and_the_others_still_run(
    client: TestClient, background: Callable[..., Future]
) -> None:
    client.app.state.spotify = PretendSpotify("Spotify is not connected to Nexus yet")
    body, opened = run_scene(client, background, commands=3, refuse=("vscode", "spotify"))
    assert body["state"] == "failed"  # half done is not "done"
    assert opened == ["chrome"]
    assert body["message"] == (
        "Opened chrome. Not done: Open vscode: not in AGENT_APPS on this laptop; "
        "Play lofi beats: Spotify is not connected to Nexus yet"
    )


def test_focus_pauses_the_music(client: TestClient, background: Callable[..., Future]) -> None:
    body, opened = run_scene(client, background, "focus", commands=1)
    assert (body["message"], opened) == ("Opened vscode. Paused the music", ["vscode"])


def test_scenes_that_cannot_run(client: TestClient) -> None:
    phone = pair(client, "phone", kind="phone")
    yoga = pair(client, "yoga")
    post = client.post
    unknown = post("/devices/yoga/actions", json={**HOME, "scene": "party"}, headers=OWNER)
    assert unknown.status_code == 404
    assert unknown.json()["detail"] == "No scene called 'party'. Scenes: home, focus"
    assert post("/devices/yoga/actions", json=HOME, headers=phone).status_code == 503  # offline
    assert post("/devices/phone/actions", json=HOME, headers=phone).status_code == 400
    assert post("/devices/yoga/actions", json=HOME, headers=yoga).status_code == 403


def test_the_app_can_list_them(client: TestClient) -> None:
    phone = pair(client, "phone", kind="phone")
    assert client.get("/scenes", headers=phone).json() == [
        {"scene": "home", "steps": ["Open vscode", "Open chrome", "Play lofi beats"]},
        {"scene": "focus", "steps": ["Pause the music", "Open vscode"]},
    ]

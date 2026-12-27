"""Tests for Spotify (NX-902) against a pretend Spotify: no account and no internet needed."""

import asyncio
import json
from collections.abc import Callable, Coroutine
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from hub.spotify import Spotify, SpotifyError, TokenFile
from hub.spotify.auth import SIGN_IN_AGAIN, challenge_of, new_verifier, sign_in_url
from hub.spotify.player import NO_DEVICE, NOT_CONNECTED

SONG = {
    "name": "Blinding Lights",
    "uri": "spotify:track:1",
    "artists": [{"name": "The Weeknd"}],
    "album": {"uri": "spotify:album:9"},
}
LAPTOP = {"id": "pc", "name": "LEGION", "type": "Computer"}
PHONE = {"id": "ph", "name": "OnePlus", "type": "Smartphone"}


class PretendSpotify:
    """Answers like the Web API, and remembers what it was asked."""

    def __init__(self) -> None:
        self.calls: list[httpx.Request] = []
        self.devices: list[dict[str, Any]] = [PHONE, LAPTOP]
        self.songs: list[dict[str, Any]] = [SONG]
        self.token_answer = httpx.Response(200, json={"access_token": "A1", "expires_in": 3600})
        self.player_answer = httpx.Response(204)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        if request.url.host == "accounts.spotify.com":
            return self.token_answer
        if request.url.path == "/v1/search":
            return httpx.Response(200, json={"tracks": {"items": self.songs}})
        if request.url.path == "/v1/me/player/devices":
            return httpx.Response(200, json={"devices": self.devices})
        return self.player_answer

    def paths(self) -> list[str]:
        return [request.url.path for request in self.calls]


@pytest.fixture
def world() -> PretendSpotify:
    return PretendSpotify()


@pytest.fixture
def tokens(tmp_path: Path) -> TokenFile:
    file = TokenFile(tmp_path / "secrets" / "spotify.json")
    file.write("R1")
    return file


def run(
    world: PretendSpotify,
    tokens: TokenFile,
    use: Callable[[Spotify], Coroutine[Any, Any, Any]],
    client_id: str = "app",
) -> Any:
    async def go() -> Any:
        spotify = Spotify(client_id, tokens, httpx.MockTransport(world))
        try:
            return await use(spotify)
        finally:
            await spotify.close()

    return asyncio.run(go())


def test_plays_the_best_match_on_the_laptop(world: PretendSpotify, tokens: TokenFile) -> None:
    said = run(world, tokens, lambda s: s.play("blinding lights"))
    assert said == "Playing Blinding Lights by The Weeknd on LEGION"
    play = world.calls[-1]
    assert (play.method, play.url.path) == ("PUT", "/v1/me/player/play")
    assert play.url.params["device_id"] == "pc"  # a computer, when nothing plays anywhere yet
    assert play.headers["authorization"] == "Bearer A1"
    # Inside its album, so the music goes on after this song.
    assert json.loads(play.content) == {
        "context_uri": "spotify:album:9",
        "offset": {"uri": "spotify:track:1"},
    }


def test_carries_on_where_music_plays_already(world: PretendSpotify, tokens: TokenFile) -> None:
    world.devices = [LAPTOP, {**PHONE, "is_active": True}]
    assert run(world, tokens, lambda s: s.play()) == "Playing music on OnePlus"
    assert world.calls[-1].content == b""  # no song: carry on
    assert "/v1/search" not in world.paths()


def test_pauses_and_searches(world: PretendSpotify, tokens: TokenFile) -> None:
    assert run(world, tokens, lambda s: s.pause()) == "Paused the music"
    found = run(world, tokens, lambda s: s.search("weeknd"))
    assert [str(track) for track in found] == ["Blinding Lights by The Weeknd"]
    assert world.calls[-1].url.params["type"] == "track"


def test_one_sign_in_is_used_for_an_hour(world: PretendSpotify, tokens: TokenFile) -> None:
    async def twice(spotify: Spotify) -> None:
        await asyncio.gather(spotify.pause(), spotify.pause())

    run(world, tokens, twice)
    assert world.paths().count("/api/token") == 1
    form = parse_qs(world.calls[0].content.decode())
    assert form == {
        "grant_type": ["refresh_token"],
        "refresh_token": ["R1"],
        "client_id": ["app"],  # and no client secret: PKCE does not need one
    }


def test_a_new_refresh_token_replaces_the_old(world: PretendSpotify, tokens: TokenFile) -> None:
    world.token_answer = httpx.Response(
        200, json={"access_token": "A2", "expires_in": 3600, "refresh_token": "R2"}
    )
    run(world, tokens, lambda s: s.pause())
    assert tokens.read() == "R2"


@pytest.mark.parametrize(
    ("answer", "message"),
    [
        (
            httpx.Response(403, json={"error": {"message": "Player command failed: Premium req"}}),
            "only with Spotify Premium",
        ),
        (httpx.Response(403, json={"error": {"message": "Restriction violated"}}), "Restriction"),
        (httpx.Response(404, json={"error": {"message": "No active device"}}), NO_DEVICE),
        (httpx.Response(429, headers={"Retry-After": "7"}), "Try again in 7 s"),
        (httpx.Response(500), "error (500)"),
        (httpx.Response(401), SIGN_IN_AGAIN),
    ],
)
def test_problems_are_said_in_words(
    world: PretendSpotify, tokens: TokenFile, answer: httpx.Response, message: str
) -> None:
    world.player_answer = answer
    with pytest.raises(
        SpotifyError, match=message.replace("(", r"\(").replace(")", r"\)").replace("\\s", r"\\s")
    ):
        run(world, tokens, lambda s: s.pause())


def test_nowhere_to_play_and_nothing_found(world: PretendSpotify, tokens: TokenFile) -> None:
    world.devices = [{**LAPTOP, "is_restricted": True}, {**PHONE, "id": None}]
    with pytest.raises(SpotifyError, match="not open anywhere"):
        run(world, tokens, lambda s: s.play())
    world.songs = []
    with pytest.raises(SpotifyError, match="found no song for 'zzz'"):
        run(world, tokens, lambda s: s.play("zzz"))


def test_it_is_optional(world: PretendSpotify, tokens: TokenFile, tmp_path: Path) -> None:
    empty = TokenFile(tmp_path / "none.json")
    for client_id, file in (("", tokens), ("app", empty)):
        with pytest.raises(SpotifyError) as error:
            run(world, file, lambda s: s.play(), client_id)
        assert str(error.value) == NOT_CONNECTED
    assert world.calls == []  # not one request leaves the hub


def test_a_sign_in_that_ended_is_forgotten(world: PretendSpotify, tokens: TokenFile) -> None:
    world.token_answer = httpx.Response(400, json={"error": "invalid_grant"})
    with pytest.raises(SpotifyError) as error:
        run(world, tokens, lambda s: s.pause())
    assert str(error.value) == SIGN_IN_AGAIN
    assert tokens.read() is None


def test_a_broken_token_file_is_no_crash(tokens: TokenFile) -> None:
    tokens.path.write_text("not json", encoding="utf-8")
    assert tokens.read() is None


def test_pkce() -> None:
    # The example from the standard, RFC 7636 appendix B.
    verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    assert challenge_of(verifier) == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    assert 43 <= len(new_verifier()) <= 128
    url = sign_in_url("app", "http://127.0.0.1:8888/callback", verifier, "S")
    query = parse_qs(urlsplit(url).query)
    assert query["code_challenge_method"] == ["S256"]
    assert query["redirect_uri"] == ["http://127.0.0.1:8888/callback"]
    assert verifier not in url  # it never leaves the hub before the last step

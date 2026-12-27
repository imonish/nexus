"""Tests for scripts/setup/spotify_login.py. The browser and Spotify are pretend, the rest real."""

import socket
import threading
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from hub.spotify import SpotifyError, TokenFile
from hub.spotify.auth import challenge_of
from scripts.setup import spotify_login
from tests.helpers import hub_settings


@pytest.fixture
def redirect_uri() -> str:
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        return f"http://127.0.0.1:{free.getsockname()[1]}/callback"


class Owner:
    """Signs in on "Spotify's page": the browser then calls back to the script."""

    def __init__(self, answer: str = "code=C1&state={state}") -> None:
        self.answer = answer
        self.asked: dict[str, list[str]] = {}

    def __call__(self, url: str) -> None:
        self.asked = parse_qs(urlsplit(url).query)
        back = self.asked["redirect_uri"][0]
        query = self.answer.format(state=self.asked["state"][0])

        def browser() -> None:
            icon = back.replace("/callback", "/favicon.ico")
            with pytest.raises(urllib.error.HTTPError):
                urllib.request.urlopen(icon, timeout=5)
            urllib.request.urlopen(f"{back}?{query}", timeout=5).read()

        threading.Thread(target=browser, daemon=True).start()


def test_signing_in_keeps_only_the_refresh_token(tmp_path: Path, redirect_uri: str) -> None:
    owner = Owner()
    forms: list[dict[str, list[str]]] = []

    def spotify(request: httpx.Request) -> httpx.Response:
        forms.append(parse_qs(request.content.decode()))
        return httpx.Response(200, json={"access_token": "A", "refresh_token": "R"})

    settings = hub_settings(tmp_path, spotify_client_id="app", spotify_redirect_uri=redirect_uri)
    spotify_login.sign_in(settings, owner, httpx.MockTransport(spotify))

    assert TokenFile(settings.spotify_token_file).read() == "R"
    assert '"A"' not in settings.spotify_token_file.read_text(encoding="utf-8")
    form = forms[0]
    assert form["code"] == ["C1"]
    # Spotify checks that whoever brings the code also knows the secret behind the challenge.
    assert owner.asked["code_challenge"] == [challenge_of(form["code_verifier"][0])]


@pytest.mark.parametrize(
    ("answer", "message"),
    [
        ("code=C1&state=someone-else", "does not belong to this sign-in"),
        ("error=access_denied&state={state}", "access_denied"),
    ],
)
def test_other_answers_connect_nothing(
    tmp_path: Path, redirect_uri: str, answer: str, message: str
) -> None:
    settings = hub_settings(tmp_path, spotify_client_id="app", spotify_redirect_uri=redirect_uri)
    with pytest.raises(SpotifyError, match=message):
        spotify_login.sign_in(settings, Owner(answer))
    assert not settings.spotify_token_file.exists()


def test_without_a_client_id_it_explains_the_steps(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(spotify_login, "get_settings", lambda: hub_settings(tmp_path))
    assert spotify_login.main() == 1
    assert "http://127.0.0.1:8888/callback" in capsys.readouterr().out

"""Signing in to Spotify with PKCE, the flow for apps that cannot keep a secret.

1. We make a random "verifier" and send only its hash to Spotify's sign-in page.
2. The owner signs in on Spotify's own page, so Nexus never sees the password.
3. Spotify sends a one-time code back to this laptop; the code works only together with the
   verifier, so someone who catches the code cannot use it.

We keep the refresh token, which gets a new one-hour access token whenever we need one. It
stops working 180 days after signing in; then the owner signs in again.
"""

import base64
import hashlib
import json
import logging
import os
import secrets
from pathlib import Path
from urllib.parse import urlencode

import httpx
from pydantic import BaseModel, ValidationError

logger = logging.getLogger("nexus.hub.spotify")

AUTHORIZE_URL = "https://accounts.spotify.com/authorize"
TOKEN_URL = "https://accounts.spotify.com/api/token"
SCOPES = "user-read-playback-state user-modify-playback-state"
SIGN_IN_AGAIN = "Spotify signed Nexus out. Run scripts\\setup\\spotify_login.py on the hub again"


class SpotifyError(Exception):
    """Spotify could not do it. The message is safe to show and says what to do."""


class Tokens(BaseModel):
    """Spotify's answer to a sign-in or a refresh."""

    access_token: str
    expires_in: int = 3600
    refresh_token: str | None = None  # a refresh does not always bring a new one


class TokenFile:
    """The refresh token on disk, outside the repo: the repo's folder may be synced to a
    cloud, and this token can control the owner's music."""

    def __init__(self, path: Path) -> None:
        self.path = path

    def read(self) -> str | None:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))["refresh_token"] or None
        except FileNotFoundError:
            return None
        except (OSError, ValueError, KeyError, TypeError):
            logger.warning("Cannot read %s: sign in to Spotify again", self.path.name)
            return None

    def write(self, refresh_token: str) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        # Write next to it, then swap: a crash halfway must not leave half a token.
        fresh = self.path.with_suffix(".new")
        fresh.write_text(json.dumps({"refresh_token": refresh_token}), encoding="utf-8")
        os.replace(fresh, self.path)

    def delete(self) -> None:
        self.path.unlink(missing_ok=True)


def new_verifier() -> str:
    return secrets.token_urlsafe(64)  # 86 characters; Spotify wants 43 to 128


def challenge_of(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def sign_in_url(client_id: str, redirect_uri: str, verifier: str, state: str) -> str:
    """The page where the owner signs in. `state` comes back, so we know the answer is ours."""
    query = {
        "client_id": client_id,
        "response_type": "code",
        "redirect_uri": redirect_uri,
        "state": state,
        "scope": SCOPES,
        "code_challenge_method": "S256",
        "code_challenge": challenge_of(verifier),
    }
    return f"{AUTHORIZE_URL}?{urlencode(query)}"


def code_form(client_id: str, redirect_uri: str, verifier: str, code: str) -> dict[str, str]:
    return {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "client_id": client_id,
        "code_verifier": verifier,
    }


def refresh_form(client_id: str, refresh_token: str) -> dict[str, str]:
    return {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
        "client_id": client_id,
    }


def read_tokens(response: httpx.Response) -> Tokens:
    """Spotify's tokens, or a SpotifyError that says what went wrong (never the tokens)."""
    if response.is_success:
        try:
            return Tokens.model_validate_json(response.content)
        except ValidationError:
            raise SpotifyError("Spotify sent an answer Nexus does not understand") from None
    try:
        reason = str(response.json().get("error", ""))
    except (ValueError, AttributeError):
        reason = ""
    if reason == "invalid_grant":
        raise SpotifyError(SIGN_IN_AGAIN)
    if reason == "invalid_client":
        raise SpotifyError("Spotify does not know this app: check SPOTIFY_CLIENT_ID in .env")
    raise SpotifyError(f"Spotify did not accept the sign-in ({response.status_code})")

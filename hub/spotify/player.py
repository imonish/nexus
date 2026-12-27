"""Play, pause and search with the Spotify Web API (NX-902).

Spotify plays on one of the owner's own devices (the laptop, the phone, a speaker); the hub
only tells it what to do. Spotify allows this for Premium accounts only.
"""

import asyncio
import logging
import time
from typing import Any

import httpx
from pydantic import BaseModel, Field, ValidationError

from hub.spotify.auth import (
    SIGN_IN_AGAIN,
    TOKEN_URL,
    SpotifyError,
    TokenFile,
    read_tokens,
    refresh_form,
)

logger = logging.getLogger("nexus.hub.spotify")

API = "https://api.spotify.com/v1"
TIMEOUT_SECONDS = 10
MAX_SEARCH = 250  # characters, Spotify's own limit
NOT_CONNECTED = (
    "Spotify is not connected to Nexus yet. Run scripts\\setup\\spotify_login.py on the hub"
)
NO_DEVICE = "Spotify is not open anywhere. Open it on your laptop or phone, then ask again"


class Track(BaseModel):
    name: str
    artist: str
    uri: str
    album_uri: str = ""

    def __str__(self) -> str:
        return f"{self.name} by {self.artist}" if self.artist else self.name


class PlayerDevice(BaseModel):
    """Somewhere Spotify is open."""

    id: str | None = None
    name: str = "your device"
    type: str = ""
    is_active: bool = False
    is_restricted: bool = False  # it takes no commands from the Web API


class DeviceList(BaseModel):
    devices: list[PlayerDevice] = Field(default_factory=list)


def read_track(item: dict[str, Any]) -> Track:
    artists = ", ".join(artist["name"] for artist in item.get("artists", []))
    album = item.get("album") or {}
    return Track(name=item["name"], artist=artists, uri=item["uri"], album_uri=album.get("uri", ""))


def explain(response: httpx.Response) -> str:
    """What to tell the owner about an error answer."""
    try:
        said = str(response.json()["error"]["message"])
    except (ValueError, KeyError, TypeError):
        said = ""
    if response.status_code == 403 and "premium" in said.lower():
        return "Spotify lets other apps control music only with Spotify Premium"
    if response.status_code == 403:
        return f"Spotify refused: {said or 'no reason given'}"
    if response.status_code == 404:
        return NO_DEVICE
    if response.status_code == 429:
        return f"Spotify is busy. Try again in {response.headers.get('retry-after', 'a few')} s"
    return f"Spotify answered with an error ({response.status_code})"


class Spotify:
    def __init__(
        self,
        client_id: str,
        tokens: TokenFile,
        transport: httpx.AsyncBaseTransport | None = None,  # tests put a pretend Spotify here
    ) -> None:
        self._client_id = client_id
        self._tokens = tokens
        self._http = httpx.AsyncClient(timeout=TIMEOUT_SECONDS, transport=transport)
        self._access = ""
        self._good_until = 0.0
        self._refreshing = asyncio.Lock()

    @property
    def connected(self) -> bool:
        return bool(self._client_id) and self._tokens.read() is not None

    async def close(self) -> None:
        await self._http.aclose()

    async def play(self, words: str = "") -> str:
        """Play the best match for the words, or carry on if there are none. Says what plays."""
        track = None
        if words.strip():
            tracks = await self.search(words)
            if not tracks:
                raise SpotifyError(f"Spotify found no song for '{words.strip()}'")
            track = tracks[0]
        device = await self._device()
        body: dict[str, Any] | None = None
        if track and track.album_uri:
            # Inside its album, so the music does not stop after one song.
            body = {"context_uri": track.album_uri, "offset": {"uri": track.uri}}
        elif track:
            body = {"uris": [track.uri]}
        await self._call("PUT", "/me/player/play", {"device_id": device.id}, body)
        return f"Playing {track or 'music'} on {device.name}"

    async def pause(self) -> str:
        await self._call("PUT", "/me/player/pause")
        return "Paused the music"

    async def search(self, words: str, limit: int = 5) -> list[Track]:
        query = {"q": words.strip()[:MAX_SEARCH], "type": "track", "limit": limit}
        response = await self._call("GET", "/search", query)
        try:
            items = response.json()["tracks"]["items"]
            return [read_track(item) for item in items if item]
        except (ValueError, KeyError, TypeError, ValidationError):
            raise SpotifyError("Spotify sent an answer Nexus does not understand") from None

    async def _device(self) -> PlayerDevice:
        """Where to play: where music plays already, else a computer, else anything."""
        response = await self._call("GET", "/me/player/devices")
        try:
            found = DeviceList.model_validate_json(response.content).devices
        except ValidationError:
            raise SpotifyError("Spotify sent an answer Nexus does not understand") from None
        usable = [device for device in found if device.id and not device.is_restricted]
        if not usable:
            raise SpotifyError(NO_DEVICE)
        return max(usable, key=lambda d: (d.is_active, d.type.lower() == "computer"))

    async def _call(
        self,
        method: str,
        path: str,
        query: dict[str, Any] | None = None,
        body: dict[str, Any] | None = None,
    ) -> httpx.Response:
        response = await self._send(method, path, query, body)
        if response.status_code == 401:  # the access token was cancelled early: get a new one
            self._good_until = 0.0
            response = await self._send(method, path, query, body)
        if response.is_success:
            return response
        logger.info("Spotify answered %d to %s %s", response.status_code, method, path)
        raise SpotifyError(SIGN_IN_AGAIN if response.status_code == 401 else explain(response))

    async def _send(
        self, method: str, path: str, query: dict[str, Any] | None, body: dict[str, Any] | None
    ) -> httpx.Response:
        headers = {"Authorization": f"Bearer {await self._access_token()}"}
        return await self._request(method, API + path, params=query, json=body, headers=headers)

    async def _request(self, method: str, url: str, **options: Any) -> httpx.Response:
        try:
            return await self._http.request(method, url, **options)
        except httpx.HTTPError as exc:
            logger.info("Cannot reach Spotify: %s", type(exc).__name__)
            raise SpotifyError("Cannot reach Spotify. Is the hub online?") from None

    async def _access_token(self) -> str:
        """An access token that is still good. One refresh at a time: Spotify may swap the
        refresh token, and then the old one stops working."""
        async with self._refreshing:
            if time.monotonic() < self._good_until:
                return self._access
            refresh = self._tokens.read() if self._client_id else None
            if refresh is None:
                raise SpotifyError(NOT_CONNECTED)
            response = await self._request(
                "POST", TOKEN_URL, data=refresh_form(self._client_id, refresh)
            )
            try:
                tokens = read_tokens(response)
            except SpotifyError as exc:
                if str(exc) == SIGN_IN_AGAIN:
                    self._tokens.delete()  # it will never work again
                raise
            if tokens.refresh_token:
                self._tokens.write(tokens.refresh_token)
            self._access = tokens.access_token
            self._good_until = time.monotonic() + max(0, tokens.expires_in - 60)
            return self._access

"""The music tools' way into Spotify, tied to one signed-in caller, with the audit log."""

import asyncio
from collections.abc import Awaitable

from starlette.datastructures import State

from hub.security.auth import Caller
from hub.spotify import SpotifyError
from mcp_servers.music import MusicError


class HubMusic:
    """Implements MusicBackend."""

    def __init__(self, state: State, caller: Caller) -> None:
        self._state = state
        self._caller = caller

    async def play(self, words: str) -> str:
        return await self._do("music.play", self._state.spotify.play(words))

    async def pause(self) -> str:
        return await self._do("music.pause", self._state.spotify.pause())

    async def search(self, words: str) -> list[str]:
        """Only looks something up, so it is not an action for the audit log."""
        try:
            return [str(track) for track in await self._state.spotify.search(words)]
        except SpotifyError as exc:
            raise MusicError(str(exc)) from None

    async def _do(self, action: str, work: Awaitable[str]) -> str:
        try:
            message = await work
        except SpotifyError as exc:
            await self._log(action, "error", str(exc))
            raise MusicError(str(exc)) from None
        await self._log(action, "ok", message)
        return message

    async def _log(self, action: str, result: str, detail: str) -> None:
        await asyncio.to_thread(
            self._state.store.log, self._caller.name, action, None, result, detail
        )

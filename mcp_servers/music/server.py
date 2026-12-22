"""The music MCP server (NX-902): three tools over the owner's Spotify.

- play_music   play a song by name, or carry on;
- pause_music  pause;
- find_songs   list matching songs without playing them.

Like the device server it only knows a backend, which the hub gives it for one signed-in
caller (hub/brain/music.py). The tools are offered even while Spotify is not connected: the
owner then hears what to do, instead of "I cannot do that".
"""

from typing import Annotated, Protocol

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field


class MusicError(Exception):
    """The music service could not do it. The message is safe to show."""


class MusicBackend(Protocol):
    async def play(self, words: str) -> str: ...

    async def pause(self) -> str: ...

    async def search(self, words: str) -> list[str]: ...


def build_music_server(backend: MusicBackend) -> MCPServer:
    server = MCPServer("nexus-music", log_level=None)

    @server.tool()
    async def play_music(
        song: Annotated[
            str,
            Field(description="Song, artist or both, as the user said it. Empty: carry on."),
        ] = "",
    ) -> str:
        """Play music or a song on Spotify, or carry on (resume) playing."""
        try:
            return await backend.play(song)
        except MusicError as exc:
            raise ToolError(str(exc)) from None

    @server.tool()
    async def pause_music() -> str:
        """Pause or stop the music that is playing. Spotify stays open: this closes no app."""
        try:
            return await backend.pause()
        except MusicError as exc:
            raise ToolError(str(exc)) from None

    @server.tool()
    async def find_songs(
        search: Annotated[str, Field(description="Song or artist to look for")],
    ) -> str:
        """Search Spotify for songs and list them, without playing."""
        try:
            songs = await backend.search(search)
        except MusicError as exc:
            raise ToolError(str(exc)) from None
        return f"Found: {'; '.join(songs)}" if songs else f"No songs found for '{search}'"

    return server

"""The music MCP server (NX-902): play, pause and find songs."""

from mcp_servers.music.server import MusicBackend, MusicError, build_music_server

__all__ = ["MusicBackend", "MusicError", "build_music_server"]

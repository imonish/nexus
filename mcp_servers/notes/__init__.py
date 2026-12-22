"""The notes MCP server (NX-1102)."""

from mcp_servers.notes.server import NoteBackend, NoteError, build_notes_server

__all__ = ["NoteBackend", "NoteError", "build_notes_server"]

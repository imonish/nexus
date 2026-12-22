"""The notes MCP server (NX-1102): two tools over the owner's notes.

- save_note     write something down;
- search_notes  find notes by meaning, so the brain can answer from them (RAG).

Like the other servers it only knows a backend, which the hub gives it for one signed-in
caller (hub/brain/notes.py).
"""

from typing import Annotated, Protocol

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field


class NoteError(Exception):
    """The notes could not be read or written. The message is safe to show."""


class NoteBackend(Protocol):
    async def save(self, text: str) -> None: ...

    async def search(self, words: str) -> list[tuple[str, str]]:
        """(when, text) of the best notes, the closest first."""
        ...


def build_notes_server(backend: NoteBackend) -> MCPServer:
    server = MCPServer("nexus-notes", log_level=None)

    @server.tool()
    async def save_note(
        text: Annotated[str, Field(description="The note, in the user's own words")],
    ) -> str:
        """Save a note, a diary entry or something the user wants to remember."""
        try:
            await backend.save(text)
        except NoteError as exc:
            raise ToolError(str(exc)) from None
        return f"Saved your note: {text}"

    @server.tool()
    async def search_notes(
        search: Annotated[str, Field(description="What the user wants to know, in a few words")],
    ) -> str:
        """Look in the user's own saved notes and diary."""
        try:
            notes = await backend.search(search)
        except NoteError as exc:
            raise ToolError(str(exc)) from None
        if not notes:
            return "None of your notes is about that."
        return "\n".join(f"Note from {when}: {text}" for when, text in notes)

    return server

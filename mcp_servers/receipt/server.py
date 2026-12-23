"""The receipt MCP server (NX-1301): one tool that reads a receipt in the basket.

The hub's nightly batch calls it. The brain does not get it: a chat never waits for OCR.
"""

from datetime import date as Date
from typing import Annotated, Protocol

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, Field


class Receipt(BaseModel):
    merchant: str
    amount: float
    currency: str = "INR"
    date: Date
    category: str


class ReceiptError(Exception):
    """The receipt could not be read. The message is safe to show."""


class ReceiptBackend(Protocol):
    async def read(self, item_id: str) -> Receipt: ...


def build_receipt_server(backend: ReceiptBackend) -> MCPServer:
    server = MCPServer("nexus-receipt", log_level=None)

    @server.tool()
    async def read_receipt(
        item_id: Annotated[str, Field(description="The id of a receipt photo in the basket")],
    ) -> Receipt:
        """Read the shop, the total, the date and the category from a receipt photo."""
        try:
            return await backend.read(item_id)
        except ReceiptError as exc:
            raise ToolError(str(exc)) from None

    return server

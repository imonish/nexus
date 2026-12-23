"""The vision MCP server (NX-1302): one tool that says what is on a meal photo.

The hub's nightly batch calls it, while the vision model is loaded instead of the brain.
"""

from typing import Annotated, Protocol

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, Field


class SeenFood(BaseModel):
    name: str
    quantity: float
    portion: str = Field(examples=["2 pieces"])


class Meal(BaseModel):
    foods: list[SeenFood]
    kcal_min: int
    kcal_max: int


class MealError(Exception):
    """The meal could not be read. The message is safe to show."""


class MealBackend(Protocol):
    async def read(self, item_id: str) -> Meal: ...


def build_vision_server(backend: MealBackend) -> MCPServer:
    server = MCPServer("nexus-vision", log_level=None)

    @server.tool()
    async def describe_meal(
        item_id: Annotated[str, Field(description="The id of a meal photo in the basket")],
    ) -> Meal:
        """List the foods on a meal photo, how much of each, and a range of calories."""
        try:
            return await backend.read(item_id)
        except MealError as exc:
            raise ToolError(str(exc)) from None

    return server

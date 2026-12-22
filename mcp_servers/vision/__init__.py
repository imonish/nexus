"""The vision MCP server (NX-1302)."""

from mcp_servers.vision.server import Meal, MealBackend, MealError, SeenFood, build_vision_server

__all__ = ["Meal", "MealBackend", "MealError", "SeenFood", "build_vision_server"]

"""Check a public server with the MCP client from services/mcp, without credentials."""

import asyncio
import logging
import os

from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client


async def smoke() -> None:
    url = os.environ.get("PROD_URL", "http://127.0.0.1:8011").rstrip("/") + "/mcp"
    async with (
        streamable_http_client(url) as (read, write),
        ClientSession(read, write) as client,
    ):
        await client.initialize()
        tools = await client.list_tools()
        names = {tool.name for tool in tools.tools}
        if names != {
            "search_place",
            "rank_resorts",
            "next_buses",
            "route",
            "snow_conditions",
            "stop_lines",
            "line_stops",
        }:
            raise RuntimeError("Unexpected public tools")
        print("Anonymous initialization passed. Seven tools found.")
        result = await client.call_tool("search_place", {"query": "Hotel Hakuba"})
        if result.is_error or "Hotel Hakuba" not in str(result.content):
            raise RuntimeError("Hotel lookup failed")
        print("Hotel Hakuba found.")


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    try:
        asyncio.run(asyncio.wait_for(smoke(), 60))
    except Exception as exc:  # noqa: BLE001 - transport errors may include the deployment URL
        raise SystemExit(f"Public MCP check failed ({type(exc).__name__})") from None

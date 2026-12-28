"""hakuba-mcp with one thing taken away, for the ablation controls. Eval only.

    ABLATE=near|snow python evals/ablated_server.py

An agent that loses `near` or its snow tools must say what it can't tell, not fill the gap. The
server that ships has no switch for this: this file edits a copy of it in memory.
"""

import os

from hakuba_mcp import server

# rank_resorts reports snow too: leaving it in would leave the snow answer in reach
REMOVED = {"snow": ("snow_conditions", "rank_resorts"), "near": ()}


def ablate(what: str) -> None:
    """Take `what` out of the module's server."""
    for tool in REMOVED[what]:
        server.mcp.remove_tool(tool)
    if what == "near":
        full = server.search_place
        server.mcp.remove_tool("search_place")

        def search_place(query: str, limit: int = 5):  # pyright: ignore[reportUnknownParameterType]
            return full(query, limit=limit)

        doc = (full.__doc__ or "").splitlines()
        search_place.__doc__ = "\n".join(line for line in doc if "near" not in line)
        server.mcp.add_tool(search_place)


if __name__ == "__main__":
    ablate(os.environ["ABLATE"])
    server.main()

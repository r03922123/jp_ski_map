import asyncio
import json

import httpx
import pytest
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager

from hakuba_mcp import remote, tracing

TOKEN = "t" * 40
HEADERS = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
INIT = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "test", "version": "0"},
    },
}


def post(path: str, body: object) -> httpx.Response:
    async def go() -> httpx.Response:
        transport = httpx.ASGITransport(app=remote.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://x.test") as c:
            return await c.post(path, content=json.dumps(body), headers=HEADERS)

    return asyncio.run(asyncio.wait_for(go(), 5))  # in-process ASGI ignores httpx timeouts


@pytest.fixture
def token(monkeypatch: pytest.MonkeyPatch) -> str:
    monkeypatch.setenv("HAKUBA_MCP_TOKEN", TOKEN)
    return TOKEN


def test_private_link_without_token_is_404(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("HAKUBA_MCP_TOKEN", raising=False)
    assert post("/mcp/" + TOKEN, INIT).status_code == 404


def test_short_token_configured_is_404(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HAKUBA_MCP_TOKEN", "short")
    assert post("/mcp/short", INIT).status_code == 404


def test_wrong_token_is_404(token: str) -> None:
    assert post("/mcp/" + "x" * 40, INIT).status_code == 404
    assert post("/mcp//", INIT).status_code == 404
    assert post("/other/" + token, INIT).status_code == 404


def test_initialize_with_token(token: str) -> None:
    r = post(f"/mcp/{token}", INIT)
    assert r.status_code == 200
    assert r.json()["result"]["serverInfo"]["name"] == "hakuba"


def test_tools_list_with_token(token: str) -> None:
    r = post(f"/mcp/{token}", {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    assert r.status_code == 200
    names = {t["name"] for t in r.json()["result"]["tools"]}
    assert names == {
        "search_place",
        "rank_resorts",
        "next_buses",
        "route",
        "snow_conditions",
        "stop_lines",
        "line_stops",
    }


def test_each_answered_request_flushes_the_traces(
    token: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    flushed: list[bool] = []
    monkeypatch.setattr(tracing, "flush", lambda: flushed.append(True))
    assert post(f"/mcp/{token}", INIT).status_code == 200
    assert post("/mcp/" + "x" * 40, INIT).status_code == 404  # refused: nothing to send
    assert flushed == [True]


def request(method: str, path: str) -> httpx.Response:
    async def go() -> httpx.Response:
        transport = httpx.ASGITransport(app=remote.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://x.test") as c:
            return await c.request(method, path, headers=HEADERS, timeout=5)

    return asyncio.run(asyncio.wait_for(go(), 5))  # in-process ASGI ignores httpx timeouts


def test_token_prefix_and_suffix_are_404(token: str) -> None:
    assert post(f"/mcp/{token}/extra", INIT).status_code == 404
    assert post(f"/mcp/{token[:-1]}", INIT).status_code == 404


def test_token_length_boundary(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HAKUBA_MCP_TOKEN", "a" * 31)
    assert post("/mcp/" + "a" * 31, INIT).status_code == 404
    monkeypatch.setenv("HAKUBA_MCP_TOKEN", "a" * 32)
    assert post("/mcp/" + "a" * 32, INIT).status_code == 200


def test_get_stream_is_refused_not_held_open(token: str) -> None:
    # nothing would ever write to a stateless event stream, so it must not open one
    r = request("GET", f"/mcp/{token}")
    assert r.status_code == 405
    assert r.headers["allow"] == "POST"


def test_lifespan_starts_and_stops() -> None:
    async def go() -> list[str]:
        inbox: asyncio.Queue[dict[str, str]] = asyncio.Queue()
        sent: list[str] = []
        for t in ("lifespan.startup", "lifespan.shutdown"):
            inbox.put_nowait({"type": t})

        async def send(msg: object) -> None:
            assert isinstance(msg, dict)
            sent.append(str(msg["type"]))  # pyright: ignore[reportUnknownArgumentType]

        await remote.app({"type": "lifespan"}, inbox.get, send)  # pyright: ignore[reportArgumentType]
        return sent

    assert asyncio.run(asyncio.wait_for(go(), 5)) == [
        "lifespan.startup.complete",
        "lifespan.shutdown.complete",
    ]


def test_a_hung_request_ends_at_the_limit(token: str, monkeypatch: pytest.MonkeyPatch) -> None:
    # Production saw requests that never returned and ran to Vercel's 300 s timeout, each
    # holding 2 GB: the limit ends them instead.
    async def hang(*_: object) -> None:
        await asyncio.sleep(60)

    monkeypatch.setattr(remote, "REQUEST_LIMIT_S", 0.2)
    monkeypatch.setattr(StreamableHTTPSessionManager, "handle_request", hang)
    assert post(f"/mcp/{token}", INIT).status_code == 504


@pytest.mark.parametrize("path", ["/mcp", "/mcp/"])
def test_public_connector(path: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("HAKUBA_MCP_TOKEN", raising=False)
    assert post(path, INIT).json()["result"]["serverInfo"]["name"] == "hakuba"
    tools = post(path, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    entries = tools.json()["result"]["tools"]
    assert len(entries) == 7
    assert len({t.get("title") for t in entries if t.get("title")}) == 7
    assert all(t["annotations"].get("title") == t["title"] for t in entries)
    for entry in entries:
        # "route" is also the normal name of a field describing a bus service.
        description = entry["description"].lower()
        assert "use route" not in description and "call route" not in description
        assert all(
            other["name"] not in description
            for other in entries
            if other != entry and "_" in other["name"]
        )
    assert all(t["annotations"]["destructiveHint"] is False for t in entries)
    assert all(t["annotations"]["openWorldHint"] is True for t in entries)
    assert all(t["annotations"]["readOnlyHint"] for t in entries)
    assert request("GET", path).status_code == 405


def test_public_controls(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(HEADERS, "Origin", "https://foreign.invalid")
    assert post("/mcp", INIT).status_code == 403
    monkeypatch.setenv("PUBLIC_URL", "https://x.test")
    monkeypatch.setitem(HEADERS, "Origin", "https://x.test")
    assert post("/mcp", INIT).status_code == 200
    assert post("/mcp", "a" * 65536).status_code == 413

    def busy(ip: str) -> bool:
        return False

    monkeypatch.setattr(remote, "admit", busy)
    response = post("/mcp", INIT)
    assert response.status_code == 429
    assert "retry-after" in response.headers


def test_public_budgets(monkeypatch: pytest.MonkeyPatch) -> None:
    from collections import OrderedDict

    from hakuba_mcp import ask

    monkeypatch.setattr(remote, "_clients", OrderedDict[str, ask.Bucket]())
    monkeypatch.setattr(remote, "_total", ask.Bucket(0, 31, lambda: 0))
    assert all(remote.admit("first") for _ in range(30))
    assert not remote.admit("first")
    assert remote.admit("second")
    assert not remote.admit("third")

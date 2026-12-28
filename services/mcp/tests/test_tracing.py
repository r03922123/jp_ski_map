import asyncio
import json
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
import respx
from mcp.server.mcpserver.exceptions import ToolError
from mlflow.entities import Trace
from mlflow.tracing.export.mlflow_v3 import MlflowV3SpanExporter

from hakuba_mcp import remote, tracing
from hakuba_mcp import server as s

API = s.API_URL
COORD = "36.69830,137.86190"  # a friend's hotel, say
CLIENT_TRACE = "0af7651916cd43dd8448eb211c80319c"


class Sent:
    """The traces MLflow would send to the tracking server, kept here instead."""

    def __init__(self) -> None:
        self.traces: list[Trace] = []

    def spans(self) -> list[Any]:
        return [span for t in self.traces for span in t.data.spans]


PLACE = {"id": "x", "name": "Secret Inn", "coord": {"lat": 36.7, "lng": 137.86}}


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> Iterator[Sent]:
    """Tracing on, with each finished trace caught where it would be uploaded."""
    box = Sent()
    monkeypatch.setenv("MLFLOW_TRACKING_URI", "http://127.0.0.1:9")  # nothing listens there
    monkeypatch.setenv("MLFLOW_ENABLE_ASYNC_TRACE_LOGGING", "false")
    monkeypatch.setattr(
        MlflowV3SpanExporter,
        "_log_trace",
        lambda self, trace, prompts, workspace=None: box.traces.append(trace),  # type: ignore[reportUnknownLambdaType]
    )
    yield box


def everything(trace: Trace) -> str:
    """All a trace would send: its info, tags and every span's attributes, status and events."""
    return trace.to_json()


@respx.mock
def test_each_tool_call_is_one_tool_span_without_its_arguments(sent: Sent) -> None:
    respx.get(f"{API}/api/places/suggest").respond(json=[PLACE])
    asyncio.run(s.mcp.call_tool("search_place", {"query": "Hotel Secret", "limit": 3}))
    tracing.flush()

    (trace,) = sent.traces
    (span,) = trace.data.spans
    assert span.name == "search_place"
    assert span.span_type == "TOOL"
    assert span.attributes["args"] == ["limit", "query"]
    assert "Hotel Secret" not in everything(trace)


@respx.mock
def test_a_failed_tool_call_is_marked_error_without_its_message(sent: Sent) -> None:
    respx.get(f"{API}/api/rank").respond(422, json={"detail": f"bad origin {COORD}"})
    with pytest.raises(ToolError):
        asyncio.run(s.mcp.call_tool("rank_resorts", {"origin": COORD}))
    tracing.flush()

    (trace,) = sent.traces
    (span,) = trace.data.spans
    assert span.status.status_code == "ERROR"
    assert span.attributes[tracing.ERROR_ATTRIBUTE] == "ToolError; Hakuba API 422"
    assert COORD not in everything(trace)


def test_over_http_a_bad_call_is_one_span_with_no_values_and_its_own_trace(
    sent: Sent, monkeypatch: pytest.MonkeyPatch
) -> None:
    # missing destination: the SDK's error message quotes every argument the agent passed
    token = "t" * 40
    monkeypatch.setenv("HAKUBA_MCP_TOKEN", token)
    call = {
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": {
            "name": "route",
            "arguments": {"origin": COORD, "Hotel Secret": 1},
            "_meta": {
                "traceparent": f"00-{CLIENT_TRACE}-b7ad6b7169203331-01",
                "baggage": "user_id=evil",
            },
        },
    }

    async def go() -> httpx.Response:
        transport = httpx.ASGITransport(app=remote.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://x.test") as c:
            headers = {
                "Accept": "application/json, text/event-stream",
                "Content-Type": "application/json",
            }
            return await c.post(f"/mcp/{token}", content=json.dumps(call), headers=headers)

    r = asyncio.run(asyncio.wait_for(go(), 5))
    assert r.json()["result"]["isError"]

    (trace,) = sent.traces  # the MCP SDK's own span is not exported
    (span,) = trace.data.spans
    assert span.attributes[tracing.ERROR_ATTRIBUTE] == "ToolError; invalid arguments: destination"
    assert span.attributes["args"] == ["origin"]
    for secret in (COORD, "Hotel Secret", "evil", CLIENT_TRACE):
        assert secret not in everything(trace)


def test_an_unknown_tool_name_is_not_kept(sent: Sent) -> None:
    with pytest.raises(ToolError):
        asyncio.run(s.mcp.call_tool("Hotel Secret", {}))
    tracing.flush()
    (trace,) = sent.traces
    assert [span.name for span in trace.data.spans] == ["unknown_tool"]
    assert "Hotel Secret" not in everything(trace)


def test_without_a_tracking_uri_nothing_is_traced_and_tools_still_work(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    caught: list[Trace] = []
    monkeypatch.setattr(
        MlflowV3SpanExporter,
        "_log_trace",
        lambda self, trace, prompts, workspace=None: caught.append(trace),  # type: ignore[reportUnknownLambdaType]
    )
    assert not tracing.enabled()  # conftest removes the URI
    with respx.mock:
        respx.get(f"{API}/api/places/suggest").respond(json=[PLACE])
        asyncio.run(s.mcp.call_tool("search_place", {"query": "x"}))
    tracing.flush()  # a no-op, not an error
    assert caught == []

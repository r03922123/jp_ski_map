"""Public read-only Streamable HTTP with support for existing private links."""

import hmac
import os
import threading
import time
from collections import OrderedDict

import anyio
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from starlette.requests import Request
from starlette.responses import PlainTextResponse
from starlette.types import Message, Receive, Scope, Send

from hakuba_mcp import ask, errors, tracing
from hakuba_mcp.server import mcp

PREFIX = "/mcp/"
MIN_TOKEN_LEN = 32
# Longer than a tool's API calls and retries (server.TOOL_LIMIT_S). Some production requests never
# returned and held 2 GB until Vercel's 300 s limit, which used up the free memory allowance.
REQUEST_LIMIT_S = 60.0


MAX_BODY = 64 * 1024
MAX_CLIENTS = 4096
_clients: OrderedDict[str, ask.Bucket] = OrderedDict()
_total = ask.Bucket(8, 80, time.monotonic)
_lock = threading.Lock()


def admit(ip: str) -> bool:
    # Vercel can run concurrent requests on one instance. Bound memory even under IP churn.
    with _lock:
        if ip not in _clients:
            if len(_clients) >= MAX_CLIENTS:
                _clients.popitem(last=False)
            _clients[ip] = ask.Bucket(1, 30, time.monotonic)
        _clients.move_to_end(ip)
        return _clients[ip].take() and _total.take()


def _allowed(path: str) -> bool:
    token = os.environ.get("HAKUBA_MCP_TOKEN", "")
    if len(token) < MIN_TOKEN_LEN or not path.startswith(PREFIX):
        return False  # fail closed: no usable token configured disables legacy links
    return hmac.compare_digest(path[len(PREFIX) :].rstrip("/").encode(), token.encode())


async def app(scope: Scope, receive: Receive, send: Send) -> None:
    if scope["type"] == "lifespan":  # nothing to start: each request builds its own manager
        while (await receive())["type"] != "lifespan.shutdown":
            await send({"type": "lifespan.startup.complete"})
        await send({"type": "lifespan.shutdown.complete"})
        return
    if scope["type"] != "http":
        return  # no websockets on Vercel
    if scope["path"].rstrip("/") == "/ask":
        await ask.app(scope, receive, send)
        return
    public = scope["path"] in {"/mcp", "/mcp/"}
    if not public and not _allowed(scope["path"]):
        await PlainTextResponse("Not Found", status_code=404)(scope, receive, send)
        return
    request = Request(scope, receive)
    origins = request.headers.getlist("origin")
    if origins and (len(origins) != 1 or origins[0] not in ask.allowed_origins()):
        await PlainTextResponse("Forbidden", status_code=403)(scope, receive, send)
        return
    if scope["method"] != "POST":
        # A stateless server never writes to a GET event stream, so it would hang until the
        # platform kills the function. 405 tells MCP clients there is no stream.
        await PlainTextResponse("POST only", status_code=405, headers={"Allow": "POST"})(
            scope, receive, send
        )
        return
    if public and not admit(ask.client_ip(request)):
        await PlainTextResponse("Busy", status_code=429, headers={"Retry-After": "1"})(
            scope, receive, send
        )
        return
    # One manager per request: serverless instances share no memory, and the platform may not
    # run the ASGI lifespan a long-lived manager needs. The SDK has no public handle on this server.
    manager = StreamableHTTPSessionManager(
        app=mcp._lowlevel_server,  # pyright: ignore[reportPrivateUsage]
        stateless=True,
        json_response=True,
    )
    started = False

    async def tracked_send(message: Message) -> None:
        nonlocal started
        started = True
        await send(message)

    # stateless, so the client's address stands in for a session (errors.session)
    with errors.in_session(ask.client_ip(request)), anyio.move_on_after(REQUEST_LIMIT_S):
        # Bound streamed bodies too. Give the SDK one complete request, then real disconnects.
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > MAX_BODY:
                await PlainTextResponse("Too large", status_code=413)(scope, receive, send)
                return
            body.extend(chunk)
        delivered = False

        async def replay() -> Message:
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        async with manager.run():
            await manager.handle_request(scope, replay, tracked_send)
    if not started:  # timed out before answering
        await PlainTextResponse("Timed out", status_code=504)(scope, receive, send)
    await anyio.to_thread.run_sync(tracing.flush)

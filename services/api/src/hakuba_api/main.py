from collections.abc import Awaitable, Callable
from typing import Annotated

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from hakuba_api import ratelimit
from hakuba_api.bus.journeys import router as journeys_router
from hakuba_api.bus.router import router as bus_router
from hakuba_api.catalog import router as catalog_router
from hakuba_api.common import Coord, UpstreamBusyError, UpstreamError
from hakuba_api.contract import Contract, ErrorCode, Health, current_contract, current_health
from hakuba_api.places.cascade import semantic_url
from hakuba_api.places.router import router as places_router
from hakuba_api.places.suggest import load_index
from hakuba_api.ranking import router as ranking_router
from hakuba_api.routing.client import (
    NoRouteError,
    OutOfScopeError,
    RoutingUnavailableError,
    ValhallaClient,
)
from hakuba_api.routing.router import get_valhalla
from hakuba_api.routing.router import router as routing_router
from hakuba_api.skiruns.router import router as skiruns_router
from hakuba_api.snow.router import router as snow_router
from hakuba_api.snow.weather import router as weather_router
from hakuba_api.terrain.profile import router as terrain_router
from hakuba_api.timing import ServerTiming

# The app's biggest request is a 25-point path (~2 KB); anything far over it is refused
# before it is read, parsed or echoed back
MAX_BODY_BYTES = 64 * 1024


class BodyTooLargeError(HTTPException):
    """Raised from inside the body read; FastAPI passes an HTTPException through as is."""

    def __init__(self) -> None:
        super().__init__(413, "request body too large")


class BodyLimit:
    """Refuse a body over the limit: by its Content-Length up front, or, when streamed
    without one, as soon as the bytes read pass it."""

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        max_bytes = self.max_bytes
        length = dict(scope["headers"]).get(b"content-length")
        if length is not None and (not length.isdigit() or int(length) > max_bytes):
            await JSONResponse({"error": "body_too_large"}, status_code=413)(scope, receive, send)
            return
        read = 0

        async def limited() -> Message:
            nonlocal read
            message = await receive()
            if message["type"] == "http.request":
                read += len(message.get("body", b""))
                if read > max_bytes:
                    raise BodyTooLargeError
            return message

        await self.app(scope, limited, send)


# Licence links for the data the API serves (CDLA-P §2.1; Foursquare's NOTICE names API docs)
_REPO = "https://github.com/r03922123/jp_ski_map/blob/main"
DESCRIPTION = f"""Code: MIT. Data: each source keeps its own licence, see \
[DATA-LICENSES.md]({_REPO}/DATA-LICENSES.md). Overture Maps Places lodging records are under \
[CDLA-Permissive-2.0]({_REPO}/LICENSES/CDLA-Permissive-2.0.txt), or for Foursquare's \
[Apache-2.0]({_REPO}/LICENSES/Apache-2.0.txt) with its \
[NOTICE]({_REPO}/LICENSES/Foursquare-NOTICE.txt), \
or for AllThePlaces' [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/)."""

app = FastAPI(title="Hakuba Ski Map API", description=DESCRIPTION)
app.add_middleware(BodyLimit, max_bytes=MAX_BODY_BYTES)
app.include_router(catalog_router)
app.include_router(routing_router)
app.include_router(places_router)
app.include_router(snow_router)
app.include_router(weather_router)
app.include_router(ranking_router)
app.include_router(bus_router)
app.include_router(journeys_router)
app.include_router(skiruns_router)
app.include_router(terrain_router)


@app.middleware("http")
async def limit_clients(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    limits = ratelimit.LIMITS
    key = ratelimit.client_key(
        request.headers.get("x-forwarded-for"),
        request.client.host if request.client else None,
        limits.trusted_hops,
    )
    if key is not None and request.url.path != "/api/health":
        wait = limits.client_retry_after(key)
        if wait is not None:
            return JSONResponse(
                {"error": "rate_limited"}, status_code=429, headers={"Retry-After": str(wait)}
            )
    return await call_next(request)


# Added last, so it is outermost: a 429 and a 413 are timed too
app.add_middleware(ServerTiming)


@app.exception_handler(RequestValidationError)
def invalid_request(_: Request, exc: RequestValidationError) -> JSONResponse:
    """FastAPI's 422, minus the `input` it would echo back (and its `ctx`, `url`)."""
    errors = [{k: e[k] for k in ("type", "loc", "msg") if k in e} for e in exc.errors()]
    return JSONResponse({"detail": errors}, status_code=422)


@app.exception_handler(BodyTooLargeError)
def body_too_large(_: Request, __: BodyTooLargeError) -> JSONResponse:
    return JSONResponse({"error": "body_too_large"}, status_code=413)


@app.exception_handler(NoRouteError)
def no_route(_: Request, __: NoRouteError) -> JSONResponse:
    return JSONResponse({"error": "no_route"}, status_code=404)


@app.exception_handler(OutOfScopeError)
def out_of_scope(_: Request, exc: OutOfScopeError) -> JSONResponse:
    """Still `no_route` for readers that know only that; `code` says why."""
    body = {"error": "no_route", "code": ErrorCode.OUT_OF_SCOPE, "message": str(exc)}
    return JSONResponse(body, status_code=404)


@app.exception_handler(RoutingUnavailableError)
def routing_unavailable(_: Request, __: RoutingUnavailableError) -> JSONResponse:
    return JSONResponse({"error": "routing_unavailable"}, status_code=503)


@app.exception_handler(UpstreamBusyError)
def upstream_busy(_: Request, exc: UpstreamBusyError) -> JSONResponse:
    return JSONResponse({"error": "upstream_busy", "source": exc.source}, status_code=503)


@app.exception_handler(UpstreamError)
def upstream_unavailable(_: Request, exc: UpstreamError) -> JSONResponse:
    return JSONResponse(
        {
            "error": "upstream_unavailable",
            "source": exc.source,
            "code": ErrorCode.UPSTREAM_UNAVAILABLE,
            "message": "The data source is unavailable. Try again shortly.",
        },
        status_code=502,
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/health")
def health(response: Response) -> Health:
    """Which build and which data answer. Calls no upstream, and no cache may keep it."""
    response.headers["Cache-Control"] = "no-store"
    return current_health()


@app.get("/api/contract")
def contract() -> Contract:
    """Error codes, sources, and which data may outlive its day (SPEC-api-contract)."""
    return current_contract()


@app.get("/api/readyz")
def readyz(valhalla: Annotated[ValhallaClient, Depends(get_valhalla)]) -> JSONResponse:
    """Deep readiness probe for pre-demo checks (index, Valhalla, optional semantic)."""
    entries_count = len(load_index())
    valhalla_status = "ok"
    try:
        probe = Coord(lat=36.70, lng=137.86)
        valhalla.matrix("walk", probe, [("probe", probe)])
    except RoutingUnavailableError:
        valhalla_status = "unavailable"

    embedding_server = semantic_url()
    if not embedding_server:
        semantic_status = "off"
    else:
        try:
            r = httpx.get(f"{embedding_server}/health", timeout=0.5)
            semantic_status = "ok" if r.is_success else "degraded"
        except (httpx.HTTPError, httpx.InvalidURL):
            semantic_status = "degraded"

    healthy = valhalla_status == "ok" and entries_count > 0
    return JSONResponse(
        {
            "status": "ok" if healthy else "degraded",
            "indexEntries": entries_count,
            "valhalla": valhalla_status,
            "semantic": semantic_status,
        },
        status_code=200 if healthy else 503,
    )

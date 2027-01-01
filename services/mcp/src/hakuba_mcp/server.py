"""MCP server: read-only Hakuba trip-planning tools over the Hakuba Ski Map HTTP API.

Each tool is a thin GET wrapper that trims the API response to what a planner needs
(ids, names, minutes, cm), so the model's context stays small. See SPEC-agent-tools.md.
"""

import json
import logging
import os
import time
from collections.abc import Callable
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from functools import wraps
from itertools import product
from pathlib import Path
from typing import Annotated, Any, Literal, cast
from urllib.parse import quote

import httpx
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field

from hakuba_mcp import provenance, scope, tracing
from hakuba_mcp.errors import POLICY, UPSTREAM, ErrorCode, ToolFailure, breaker

log = logging.getLogger(__name__)

API_URL = os.environ.get("HAKUBA_API_URL", "http://127.0.0.1:8010").rstrip("/")
# The API's snow fallback answers after its own 15 s Open-Meteo timeout, so allow 20 s
CALL_TIMEOUT_S, CONNECT_TIMEOUT_S = 20.0, 5.0
# All of a tool's calls and retries together must end inside remote.py's 60 s limit: it cannot
# stop a thread. A retry with less than MIN_CALL_S left is not worth starting.
TOOL_LIMIT_S, MIN_CALL_S = 50.0, 3.0
RETRY_PAUSE_S = 0.3
JST = timezone(timedelta(hours=9))
_deadline: ContextVar[float | None] = ContextVar("deadline", default=None)

SortKey = Literal[
    "walk_time",
    "new_snow",
    "snow_depth",
    "lifts_open",
    "runs",
    "area",
    "run_length",
    "vertical",
    "price",
]
RESORTS = 10  # in the catalog: more can't be ranked
BUSES_PER_RESORT = 3  # the API's MAX_OPTIONS_PER_RESORT: more can't be listed
SNOW_SORTS: frozenset[SortKey] = frozenset({"new_snow", "snow_depth", "lifts_open"})


def _record_for_eval(
    tool: str, arguments: dict[str, Any], output: Any, is_error: bool, start_ns: int
) -> None:
    """Append one tool call to the JSONL file named by HAKUBA_MCP_EVAL_TRACE. Only run_eval.py's
    `agy` runner sets it: it holds argument values, which the MLflow span must not."""
    trace_path = os.environ.get("HAKUBA_MCP_EVAL_TRACE", "")
    if not trace_path:
        return
    if not isinstance(output, str):
        output = json.dumps(output, ensure_ascii=False, default=str)
    record = {
        "tool": tool,
        "input": arguments,
        "output": output,
        "is_error": is_error,
        "start_ns": start_ns,
        "end_ns": time.time_ns(),
    }
    with Path(trace_path).open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, ensure_ascii=False) + "\n")


class TracedServer(MCPServer):
    """MCPServer that wraps every tool call in an MLflow span when tracing is on."""

    async def call_tool(self, name: str, arguments: dict[str, Any], context: Any = None) -> Any:
        tool = self._tool_manager.get_tool(name)
        declared = set(tool.parameters.get("properties", {})) if tool else set[str]()
        start_ns = time.time_ns()
        # declared names only: an agent could put anything, even a hotel name, in a key
        # the name too: an unknown one is the client's string, so it is not kept either
        with tracing.tool_span(
            name if tool else "unknown_tool", sorted(declared & arguments.keys())
        ):
            try:
                result = await super().call_tool(name, arguments, context)
            except Exception as exc:
                _record_for_eval(name, arguments, str(exc), True, start_ns)
                raise
            structured = getattr(result, "structured_content", None)
            output = result if structured is None else structured
            _record_for_eval(
                name, arguments, output, bool(getattr(result, "is_error", False)), start_ns
            )
            return result


mcp = TracedServer(
    "hakuba",
    instructions=(
        "Tools for planning a ski day in Hakuba Valley, Japan (10 resorts). Places are passed "
        "between tools as 'lat,lng' strings. Bus times are estimates from published timetables."
    ),
)


def _seconds(value: Any) -> int | None:
    """A Retry-After in seconds; None for a date or anything else."""
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return None


def _failure(path: str, r: httpx.Response) -> ToolError:
    """An API error answer in our codes: its own `code` when it sends one, else by status."""
    try:
        raw: Any = r.json()
    except ValueError:
        raw = None
    body = cast(dict[str, Any], raw) if isinstance(raw, dict) else {}
    detail = str(body.get("message") or body.get("detail") or body.get("error") or r.text)[:300]
    message = f"Hakuba API {r.status_code} on {path}: {detail}"
    if body.get("code") in list(ErrorCode):
        code = ErrorCode(body["code"])
    elif r.status_code == 504:
        code = ErrorCode.UPSTREAM_TIMEOUT
    elif r.status_code == 429 or r.status_code >= 500:
        code = ErrorCode.UPSTREAM_UNAVAILABLE
    elif r.status_code == 404:
        code = ErrorCode.NOT_FOUND
    else:  # the model's own arguments: like the SDK's validation errors, it has no code
        return ToolError(f"{message}. Next step: correct the arguments and call again.")
    wait = _seconds(body.get("retryAfterSeconds"))
    if wait is None:
        wait = _seconds(r.headers.get("Retry-After"))
    return ToolFailure(code, message, retry_after_s=wait if code in UPSTREAM else None)


# Shared pooled client so multi-tool agent loops reuse TCP/TLS connections to the API.
_http = httpx.Client(
    limits=httpx.Limits(max_connections=16, max_keepalive_connections=8, keepalive_expiry=60),
)


def _call(path: str, query: dict[str, Any], limit_s: float) -> Any:
    timeout = httpx.Timeout(limit_s, connect=min(CONNECT_TIMEOUT_S, limit_s))
    try:
        r = _http.get(f"{API_URL}{path}", params=query, timeout=timeout)
    except httpx.TimeoutException as e:
        raise ToolFailure(
            ErrorCode.UPSTREAM_TIMEOUT, f"Hakuba API did not answer in time ({type(e).__name__})"
        ) from e
    except httpx.HTTPError as e:
        raise ToolFailure(
            ErrorCode.UPSTREAM_UNAVAILABLE, f"Hakuba API not reachable ({type(e).__name__})"
        ) from e
    if not r.is_success:  # a redirect too: no endpoint of the API sends one
        raise _failure(path, r)
    try:
        return r.json()
    except ValueError as e:
        raise _malformed(path) from e


def _malformed(what: str) -> ToolFailure:
    return ToolFailure(
        ErrorCode.UPSTREAM_UNAVAILABLE, f"Hakuba API sent an answer that can't be read ({what})"
    )


def _get[T: (list[Any], dict[str, Any])](
    path: str, params: dict[str, Any] | None, shape: type[T]
) -> T:
    """GET the API within the code's retry budget. Every failure is a ToolError with a code; an
    answer of the wrong shape is one too, or `{}` would read as "no results"."""
    query = {k: v for k, v in (params or {}).items() if v is not None}
    deadline = _deadline.get() or time.monotonic() + TOOL_LIMIT_S
    attempt = 0
    breaker.check()
    while True:
        left = deadline - time.monotonic()
        try:
            data = _call(path, query, max(0.1, min(CALL_TIMEOUT_S, left)))
            if not isinstance(data, shape):
                raise _malformed(path)
        except ToolFailure as e:
            if e.code not in UPSTREAM:
                breaker.answered()
                raise
            left = deadline - time.monotonic()
            # told when to come back: that is for the model, not for a second try right now
            if (
                attempt < POLICY[e.code].retries
                and e.retry_after_s is None
                and left > RETRY_PAUSE_S + MIN_CALL_S
            ):
                attempt += 1
                time.sleep(RETRY_PAUSE_S)
                continue
            breaker.failed()
            raise
        except ToolError:
            breaker.answered()  # it refused the arguments, so it is up
            raise
        breaker.answered()
        return data


def _obj(value: Any) -> dict[str, Any]:
    """A nested JSON object, or {} when the API sent null (e.g. snow unknown)."""
    return value or {}


def _coord(c: dict[str, float]) -> str:
    return f"{c['lat']:.5f},{c['lng']:.5f}"


def _min(seconds: float | None) -> float | None:
    return None if seconds is None else round(seconds / 60, 1)


def _to_minute(iso: str | None) -> str | None:
    """An ISO time cut to the minute, as the bus times are (local time, JST)."""
    return iso[:16] if iso else None


# Every tool only reads. A tool that writes needs a contract change first (SPEC-agent-tools).
RISK = {"hakuba/risk": "low"}


def _coded[**P, R](fn: Callable[P, R]) -> Callable[P, R]:
    """Give the tool its time limit, and turn an answer it can't read into a coded failure."""

    @wraps(fn)
    def run(*args: P.args, **kwargs: P.kwargs) -> R:
        token = _deadline.set(time.monotonic() + TOOL_LIMIT_S)
        try:
            return fn(*args, **kwargs)
        except (KeyError, TypeError, ValueError, AttributeError, IndexError) as e:
            log.exception("%s could not read the API's answer", fn.__name__)
            raise _malformed(type(e).__name__) from e
        finally:
            _deadline.reset(token)

    return run


def _in_area(*places: str) -> None:
    for place in places:
        if scope.outside_point(place) or scope.outside_name(place):
            raise ToolFailure(ErrorCode.OUT_OF_SCOPE, f"{place!r} is outside Hakuba Valley")


def _moment(at: str | None) -> tuple[str | None, str | None]:
    """`at` for the API, and its day in Japan. A time without an offset is Japan time: the API
    would read it in its server's zone."""
    if at is None:
        return None, datetime.now(JST).date().isoformat()
    try:
        moment = datetime.fromisoformat(at)
    except ValueError:
        return at, None  # the API refuses it and says why
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=JST)
        at = moment.isoformat()
    return at, moment.astimezone(JST).date().isoformat()


def public_tool(title: str):
    """Some directories read annotations.title while newer MCP clients read title."""
    annotations = ToolAnnotations(
        title=title, read_only_hint=True, destructive_hint=False, open_world_hint=True
    )

    def register[**P, R](fn: Callable[P, R]) -> Callable[P, R]:
        return mcp.tool(title=title, annotations=annotations, meta=dict(RISK))(_coded(fn))

    return register


@public_tool("Find a place in Hakuba")
def search_place(query: str, limit: int = 5, near: str | None = None) -> list[dict[str, Any]]:
    """Find a place in Hakuba by name (English or Japanese), category or Google Maps link.

    A category query such as 'coffee near Happo' or 'onsen' returns only places of that
    category, nearest first.

    near: 'lat,lng' to search from. Pass it for any "nearest", "closest" or "nearby" question
    (the user's hotel or stop, found with this tool first). Without it the village centre counts
    as the start, which is wrong for someone staying in Goryu or Tsugaike.

    Returns places with `coord` as a 'lat,lng' string, a stable `id`, and `category`
    (resorts, stops, food, stays, onsen, or null). No match is the error NOT_FOUND, a place
    outside the valley OUT_OF_SCOPE.
    """
    if near is not None:
        _in_area(near)
    places = _get("/api/places/suggest", {"q": query, "limit": limit, "near": near}, list)
    outside = scope.outside_name(query)
    names = [f"{p['name']} {p.get('nameJa') or ''}" for p in places]
    if outside and not scope.names_it(outside, names):
        raise ToolFailure(ErrorCode.OUT_OF_SCOPE, f"{query!r} is outside Hakuba Valley")
    if not places:
        raise ToolFailure(
            ErrorCode.NOT_FOUND,
            f"No place in Hakuba matches {query!r}",
            next_step="Try once with a shorter name, the Japanese name or a category such as "
            "'coffee near Happo'. Then say you could not find it, not that it doesn't exist.",
        )
    return [
        {
            "id": p["id"],
            "name": p["name"],
            "nameJa": p.get("nameJa"),
            "kind": p.get("kind"),
            "coord": _coord(p["coord"]),
            "detail": p.get("detail"),
            "category": p.get("category"),
        }
        for p in places
    ]


@public_tool("Compare ski resorts")
def rank_resorts(
    origin: str,
    sort: SortKey = "walk_time",
    night_skiing: bool | None = None,
    hakuba_valley_pass: bool | None = None,
    max_walk_min: float | None = None,
    top: Annotated[int, Field(ge=1, le=RESORTS)] = 5,
) -> list[dict[str, Any]]:
    """Rank the Hakuba Valley resorts from an origin by ONE criterion and return the top ones.

    origin: 'lat,lng'. sort: walk_time (shortest walk first), new_snow
    (cm, today as the resort reports it), snow_depth (cm, as the resort reports it),
    lifts_open (share of lifts open, 0 to 1, as the resort reports today),
    runs (as each resort counts them), area (skiable ha),
    run_length (total run length, m), vertical (m), price (cheapest day ticket, JPY).
    Filters are optional. top: how many resorts, 1 to 10 (all of them).
    Each item gives resortId, walkMin (to the resort's nearest entrance), sortValue (in the
    sort's unit) and the resort's own depthCm and newSnowCm: value, source, asOf (JST),
    fetchedAt, stale, provenance. stale true = over 90 minutes old: say when it is from.
    Snow and lifts rank by reports only. rank null = that resort did not report it: it comes
    last and has no place, so never call it the least snowy. modelEstimate appears only where a
    report is missing: say it is an estimate, and never rank or compare by it.
    """
    _in_area(origin)
    ranked = _get(
        "/api/rank",
        {
            "from": origin,
            "sort": sort,
            "nightSkiing": night_skiing,
            "hakubaValleyPass": hakuba_valley_pass,
            "maxWalkMin": max_walk_min,
        },
        list,
    )
    if not ranked:
        raise ToolFailure(
            ErrorCode.NOT_FOUND,
            "No resort passes these filters",
            next_step="Drop or loosen a filter (max_walk_min, night_skiing, hakuba_valley_pass) "
            "and say which one you changed.",
        )
    # the API ranks on without its snow source, and then every resort would read "not reported"
    if sort in SNOW_SORTS and all(r["snow"] is None for r in ranked):
        raise ToolFailure(ErrorCode.UPSTREAM_UNAVAILABLE, "The snow reports could not be read")
    out: list[dict[str, Any]] = []
    for r in ranked[:top]:
        snow = _obj(r.get("snow"))
        depth, new = _obj(snow.get("depthCm")), _obj(snow.get("newSnowCm"))
        reported = {
            "snow_depth": provenance.reading(
                depth.get("reported"), depth.get("provider"), depth.get("asOf")
            ),
            "new_snow": provenance.reading(
                new.get("reported"), new.get("provider"), new.get("asOf")
            ),
        }
        placed = r["rank"] is not None or r["sortValue"] is not None
        if sort in reported and placed and r["sortValue"] != reported[sort]["value"]:
            # A place earned by anything but the report would be a model's: refuse the ranking.
            # (The other way round is fine: a report too old to rank is still shown.)
            raise _malformed("a snow rank without a report")
        out.append(
            {
                "rank": r["rank"],
                "resortId": r["resortId"],
                "name": r["name"],
                "sortValue": r["sortValue"],
                "walkMin": _min(r.get("walkS")),
                "depthCm": reported["snow_depth"],
                "newSnowCm": reported["new_snow"],
                **provenance.fallback(
                    snow, reported["snow_depth"]["value"], reported["new_snow"]["value"]
                ),
            }
        )
    return out


@public_tool("Find upcoming shuttles")
def next_buses(
    origin: str,
    at: str | None = None,
    origin_name: str | None = None,
    per_resort: Annotated[int, Field(ge=1, le=BUSES_PER_RESORT)] = 2,
) -> dict[str, Any]:
    """Next direct Hakuba Valley shuttle buses from an origin to each reachable resort.

    origin: 'lat,lng'. at: ISO time like 2026-12-20T08:00:00+09:00 (default now, JST).
    origin_name: the hotel's name, so its own pickup stop counts as 0 min walk.
    per_resort: how many buses to list for each resort, 1 to 3.
    Direct buses only. A resort with no options has no direct bus left that day, but a journey
    with a change of bus may exist: the web map shows those, this tool does not.
    Returns `basis` (always published: a day outside the published timetables is NO_DATA), and
    per resort the earliest options: board stop and its stable boardStopId, walkMin to it,
    departs/arrives (local time), rideMin.
    When `timed` is false the timetable has no time at the boarding stop or at the resort:
    `departs` is the time at `departsFrom`, which can be an earlier stop (the bus reaches the
    boarding stop later, at an unpublished time). Arrival and ride duration are unknown
    because the stop order may vary. `estimated` lists approximate road times for
    lines that print only the first stop time. No live positions are available.
    With no bus to give it is an error: SERVICE_ENDED = the day's last direct bus from here has
    gone, NO_DATA = no direct bus from here at all that day.
    """
    _in_area(origin)
    at, day = _moment(at)
    query = {"from": origin, "at": at, "name": origin_name}
    res = _get("/api/bus/options", query, dict)
    if not any(r["options"] for r in res["resorts"]):
        raise _no_bus(res, query, day)
    return {
        "status": res["status"],
        "nextServiceDate": res.get("nextServiceDate"),
        "basis": res.get("basis"),
        "newerTimetablePending": res.get("newerSourcePending"),
        "resorts": [
            {
                "resortId": r["resortId"],
                "options": [
                    {
                        "boardStopId": o["boardStopId"],
                        "boardStop": o["boardStopName"],
                        "walkMin": _min(o["walkS"]),
                        "departs": _to_minute(o["departsAt"]),
                        "arrives": _to_minute(o["arrivesAt"]),  # None when untimed
                        "rideMin": _min(o["rideS"]),
                        "route": o["routeName"],
                        "timed": o["timed"],
                    }
                    # untimed only: firstStopName is spelled as in the timetable file, so on a
                    # timed option it can differ from boardStop for the same stop
                    | ({} if o["timed"] else {"departsFrom": o["firstStopName"]})
                    | _estimated(o)
                    for o in r["options"][:per_resort]
                ],
            }
            for r in res["resorts"]
        ],
    }


def _no_bus(res: dict[str, Any], query: dict[str, Any], day: str | None) -> ToolFailure:
    """Why there is no bus: the day's service is over, or there is none that day."""
    code, status = res.get("code"), res["status"]
    if code is None and status == "ok":
        # an API without `code` (before its PR 282), or no direct bus from here: were there any
        # earlier that day?
        start = _get("/api/bus/options", query | {"at": f"{day}T00:00:00+09:00"}, dict)
        ended = any(r["options"] for r in start["resorts"])
        code = ErrorCode.SERVICE_ENDED if ended else ErrorCode.NO_DATA
    if code == ErrorCode.SERVICE_ENDED:
        first = res.get("nextFirstBus")
        after = (
            f". The next first bus is {_to_minute(first['departsAt'])} from "
            f"{first['boardStopName']} ({first['routeName']})"
            if first
            else ""
        )
        return ToolFailure(
            ErrorCode.SERVICE_ENDED, f"The last bus from here on {day} has gone{after}"
        )
    if status == "awaiting_review":
        return ToolFailure(ErrorCode.NO_DATA, f"The timetable for {day} is not checked yet")
    if status == "ok":
        return ToolFailure(
            ErrorCode.NO_DATA,
            f"No direct shuttle to a resort from here on {day}",
            next_step="Check the walk with route, or ask for another starting place.",
        )
    nearest, following = res.get("nearestServiceDate"), res.get("nextServiceDate")
    projected = " (projected from last season)" if res.get("basis") == "expected" else ""
    return ToolFailure(
        ErrorCode.NO_DATA,
        f"No shuttle runs on {day}"
        + (
            f". The nearest service day is {nearest}"
            if nearest
            else f". The next service day is {following}{projected}"
            if following
            else ""
        ),
        next_step="Tell the user no bus runs that day. Give another day's times only if they ask "
        "for that day, and name it.",
    )


def _estimated(option: dict[str, Any]) -> dict[str, list[str]]:
    """Which times of an option are road-time estimates (SPEC-bus-schedules v1.4)."""
    names = [
        name
        for name, key in (("departs", "departureTimeSource"), ("arrives", "arrivalTimeSource"))
        if option.get(key) == "estimated"
    ]
    return {"estimated": names} if names else {}


@public_tool("Check departures at a stop")
def stop_lines(stop_id: str, at: str | None = None) -> dict[str, Any]:
    """Which shuttle lines stop at one bus stop, with the next times there.

    stop_id: a stable stop id such as 'stop-hotel-hakuba'.
    at: ISO time like 2027-01-12T08:00:00+09:00 (default now, JST).
    Returns `basis` (published, or expected = that day has no published timetable for some line,
    so last season's is moved to it: say it is not confirmed) and per line:
    route, toward (the direction's last stop), rule (board_and_alight, board_only, or
    alight_only = the bus only drops off here, so `nextTimes` are arrivals), nextTimes
    (at most three, local HH:MM), lastTime, the service period, freeWithPass and adultJpy.
    Lines you can board come first. Empty nextTimes = no time is printed at this stop, or, when
    `code` is SERVICE_ENDED, the day's last bus here has gone. No line at all is the error NO_DATA.
    """
    at, day = _moment(at)
    try:
        res = _get(f"/api/bus/stops/{quote(stop_id, safe='')}/lines", {"at": at}, dict)
    except ToolFailure as e:
        if e.code is not ErrorCode.NOT_FOUND:
            raise
        raise ToolFailure(
            ErrorCode.NOT_FOUND,
            f"No stop has the id {stop_id!r}",
            next_step="Take the id of a stop from search_place (`kind` stop), boardStopId in "
            "next_buses or stopId in line_stops.",
        ) from e
    if not res["lines"]:
        raise ToolFailure(ErrorCode.NO_DATA, f"No shuttle line stops at {res['name']} on {day}")
    # The lines are still the answer to "which lines stop here", so this is not an error
    ended = not any(x["nextTimes"] for x in res["lines"]) and any(
        x["lastTime"] for x in res["lines"]
    )
    return {
        "stop": res["name"],
        "basis": res["basis"],
        "code": ErrorCode.SERVICE_ENDED.value if ended else None,
        "lines": [
            {
                "routeId": line["routeId"],
                "route": line["name"],
                "toward": line["toward"],
                "rule": line["rule"],
                "nextTimes": line["nextTimes"],
                "lastTime": line["lastTime"],
                "service": f"{line['serviceFrom']}..{line['serviceTo']}",
                "freeWithPass": line["freeWithPass"],
                "adultJpy": line["adultJpy"],
            }
            for line in res["lines"]
        ],
    }


@public_tool("List stops on a shuttle line")
def line_stops(route_id: str, at: str | None = None) -> dict[str, Any]:
    """The stops one shuttle line serves, in order, per direction.

    route_id: e.g. 'e2'. at: ISO time (default now, JST),
    which picks the timetable period in force that day.
    Returns the route, `basis`, the service period, fare, and per direction the stops with
    stopId, rule (board_and_alight, board_only, alight_only) and the first and last printed
    time at each stop (null = no time printed there). An unknown line is the error NOT_FOUND, one
    that doesn't run that day NO_DATA.
    """
    at, day = _moment(at)
    path = f"/api/bus/lines/{quote(route_id, safe='')}"
    try:
        res = _get(path, {"at": at}, dict)
    except ToolFailure as e:
        if e.code is not ErrorCode.NOT_FOUND:
            raise
        raise _no_line(path, route_id, day) from e
    return {
        "routeId": res["routeId"],
        "route": res["name"],
        "basis": res["basis"],
        "service": f"{res['serviceFrom']}..{res['serviceTo']}",
        "freeWithPass": res["freeWithPass"],
        "adultJpy": res["adultJpy"],
        "directions": [
            {
                "id": d["id"],
                "stops": [
                    {
                        "stopId": x["stopId"],
                        "stop": x["name"],
                        "rule": x["rule"],
                        "first": x["first"],
                        "last": x["last"],
                    }
                    for x in d["stops"]
                ],
            }
            for d in res["directions"]
        ],
    }


def _no_line(path: str, route_id: str, day: str | None) -> ToolFailure:
    """The API says 404 for an unknown line and for one not running that day: ask it about the
    middle of the season to tell them apart."""
    season = _get("/api/bus/season", None, dict)
    start, end = (datetime.fromisoformat(season[k]) for k in ("start", "end"))
    try:
        line = _get(path, {"at": f"{(start + (end - start) / 2).date()}T12:00:00+09:00"}, dict)
    except ToolFailure as e:
        if e.code is not ErrorCode.NOT_FOUND:
            raise
        return ToolFailure(
            ErrorCode.NOT_FOUND,
            f"No line has the id {route_id!r}",
            next_step="Take a routeId from stop_lines.",
        )
    return ToolFailure(
        ErrorCode.NO_DATA,
        f"Line {route_id!r} does not run on {day}; it runs {line['serviceFrom']} to "
        f"{line['serviceTo']}",
    )


def _entrances(place: str, resorts: list[dict[str, Any]]) -> list[tuple[str, str | None]]:
    """The points a walk can start or end at, each with its entrance's name: every access point
    of a resort id, or just the 'lat,lng' itself, which has no name."""
    if "," in place:
        return [(place, None)]
    for resort in resorts:
        if resort["id"] == place:
            return [(_coord(a["coord"]), a["name"]["en"]) for a in resort["accessPoints"]]
    ids = ", ".join(r["id"] for r in resorts)  # so the agent's retry needs no guess
    raise ToolFailure(
        ErrorCode.NOT_FOUND,
        f"unknown place {place!r}",
        next_step=f"Pass 'lat,lng' (search_place gives it) or a resort id: {ids}",
    )


@public_tool("Estimate a walking route")
def route(origin: str, destination: str) -> dict[str, Any]:
    """Walking ETA between two places (Valhalla routing).

    origin / destination: 'lat,lng', or a resort id (e.g. 'happo-one') for its nearest entrance.
    Returns mode ("walk"), durationMin, distanceKm and a one-line summary of the way. For a
    resort id also originEntrance / destinationEntrance, the entrance that walk uses: name it,
    because a resort can have two that are far apart.
    """
    _in_area(origin, destination)
    resorts: list[dict[str, Any]] = (
        [] if "," in origin and "," in destination else _get("/api/resorts", None, list)
    )
    starts, ends = _entrances(origin, resorts), _entrances(destination, resorts)
    walks: list[tuple[dict[str, Any], str | None, str | None]] = []
    no_way: ToolFailure | None = None
    # at most 2 x 2 calls. Any other failure ends the tool: the entrance left out may be nearest
    for (start, start_name), (end, end_name) in product(starts, ends):
        try:
            r = _get("/api/route", {"mode": "walk", "from": start, "to": end}, dict)
            walks.append((r, start_name, end_name))
        except ToolFailure as e:
            if e.code is not ErrorCode.NOT_FOUND:
                raise
            no_way = e
    if not walks:
        raise ToolFailure(
            ErrorCode.NOT_FOUND,
            "No walking way joins these two points",
            next_step="Check both coordinates with search_place. Do not estimate a time.",
        ) from no_way
    r, start_name, end_name = min(walks, key=lambda w: w[0]["durationS"])
    return {
        "mode": r["mode"],  # "walk": says so to a client whose tool list still offers drive
        "durationMin": _min(r["durationS"]),
        "distanceKm": round(r["distanceM"] / 1000, 1),
        "summary": r.get("summary"),
        **({"originEntrance": start_name} if start_name else {}),
        **({"destinationEntrance": end_name} if end_name else {}),
    }


@public_tool("Check resort snow forecasts")
def snow_conditions() -> list[dict[str, Any]]:
    """Current snow depth, new snow and temperature for every Hakuba resort.

    depthCm and newSnowCm (today's snowfall) are what the resort itself reports. Each has value,
    source, asOf (when the source reported it, JST; null = it prints no time), fetchedAt (when
    we read it; null = unknown), stale (true = over 90 minutes old: say when it is from; null = no
    time) and provenance "reported". value null = not reported: say so,
    never 0. measuredAt is the resort's measuring point where it names one; no page says base or
    summit. modelEstimate appears only where a report is missing, with provenance "model": call
    it an estimate. forecast is the model's new snow for the next 24 and 72 h. temperatureC is a
    forecast for this hour at elevationM metres. No crowd data is included.
    """
    reports = _get("/api/snow", None, list)
    if not reports:
        raise ToolFailure(ErrorCode.NO_DATA, "No resort has a snow report")
    # the same values the web map and list show (the API's ResortSnow contract)
    contract = {c["resortId"]: c for c in _get("/api/snow/resorts", None, list)}
    out: list[dict[str, Any]] = []
    for s in reports:
        c = contract[s["resortId"]]  # missing: a broken answer, not "nothing reported"
        depth, new = provenance.depth(c), provenance.new_snow(c, s)
        out.append(
            {
                "resortId": s["resortId"],
                "depthCm": depth | {"measuredAt": provenance.measured_at(c)},
                "newSnowCm": new,
                **provenance.fallback(s, depth["value"], new["value"]),
                "forecast": provenance.forecast(s),
                "temperatureC": c.get("temperatureC"),
                "elevationM": c.get("elevationM"),
                "temperatureSource": c.get("temperatureSource"),
            }
        )
    return out


@mcp.prompt()
def plan_ski_day(start: str, date: str = "today") -> str:
    """Plan a ski day in Hakuba from a starting place."""
    return f"""Plan a ski day in Hakuba Valley starting from "{start}" on {date}.
1. Find the origin with search_place and use its 'lat,lng' coord from then on.
2. Check snow with snow_conditions.
3. Rank resorts with rank_resorts on the criterion that matters most (new_snow on a powder
   day, walk_time otherwise).
4. For the top pick, get next_buses from the origin (pass origin_name) and the walking route.
5. A tool error names a code and the next step: follow it, and never fill the gap from memory.
6. Answer with the resort, departure and arrival times and snow in cm, and say that bus
   times are timetable estimates, so check before leaving."""


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()

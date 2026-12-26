"""MCP server: read-only Hakuba trip-planning tools over the Hakuba Ski Map HTTP API.

Each tool is a thin GET wrapper that trims the API response to what a planner needs
(ids, names, minutes, cm), so the model's context stays small. See SPEC-agent-tools.md.
"""

import json
import os
import time
from pathlib import Path
from typing import Any, Literal

import httpx
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

from hakuba_mcp import tracing

API_URL = os.environ.get("HAKUBA_API_URL", "http://127.0.0.1:8010").rstrip("/")
# The API's snow fallback answers after its own 15 s Open-Meteo timeout, so allow 20 s. A tool
# makes at most 2 calls, which must end inside remote.py's 60 s limit: it cannot stop a thread.
TIMEOUT = httpx.Timeout(20.0, connect=5.0)

SortKey = Literal[
    "walk_time",
    "new_snow",
    "fresh_snow",
    "snow_depth",
    "lifts_open",
    "runs",
    "area",
    "run_length",
    "vertical",
    "price",
]


def _write_eval_trace(
    trace_path: str,
    name: str,
    arguments: dict[str, Any],
    output: Any,
    is_error: bool,
    start_ns: int,
    end_ns: int,
) -> None:
    """Append one tool call record to a local eval trace JSONL (opt-in via env var only)."""
    if isinstance(output, str):
        serialized = output
    else:
        try:
            serialized = json.dumps(output, ensure_ascii=False, default=str)
        except TypeError:
            serialized = str(output)
    record = {
        "tool": name,
        "input": arguments,
        "output": serialized,
        "is_error": is_error,
        "start_ns": start_ns,
        "end_ns": end_ns,
    }
    with Path(trace_path).open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, ensure_ascii=False) + "\n")


class TracedServer(MCPServer):
    """MCPServer that wraps every tool call in an MLflow span when tracing is on."""

    async def call_tool(self, name: str, arguments: dict[str, Any], context: Any = None) -> Any:
        tool = self._tool_manager.get_tool(name)
        declared = set(tool.parameters.get("properties", {})) if tool else set[str]()
        trace_path = os.environ.get("HAKUBA_MCP_EVAL_TRACE", "")
        start_ns = time.time_ns()
        # declared names only: an agent could put anything, even a hotel name, in a key
        # the name too: an unknown one is the client's string, so it is not kept either
        with tracing.tool_span(
            name if tool else "unknown_tool", sorted(declared & arguments.keys())
        ):
            try:
                result = await super().call_tool(name, arguments, context)
            except Exception as exc:
                if trace_path:
                    _write_eval_trace(
                        trace_path, name, arguments, str(exc), True, start_ns, time.time_ns()
                    )
                raise
            if trace_path:
                structured = getattr(result, "structured_content", None)
                is_err = bool(getattr(result, "is_error", False))
                _write_eval_trace(
                    trace_path,
                    name,
                    arguments,
                    structured if structured is not None else result,
                    is_err,
                    start_ns,
                    time.time_ns(),
                )
            return result


mcp = TracedServer(
    "hakuba",
    instructions=(
        "Tools for planning a ski day in Hakuba Valley, Japan (10 resorts). Places are passed "
        "between tools as 'lat,lng' strings. Bus times are estimates from published timetables."
    ),
)


def _get(path: str, params: dict[str, Any] | None = None) -> Any:
    """GET the API; turn transport and HTTP errors into a ToolError the model can read."""
    query = {k: v for k, v in (params or {}).items() if v is not None}
    try:
        r = httpx.get(f"{API_URL}{path}", params=query, timeout=TIMEOUT)
    except httpx.HTTPError as e:
        raise ToolError(f"Hakuba API not reachable ({type(e).__name__})") from e
    if r.is_error:
        try:
            detail = str(r.json()["detail"])  # FastAPI's error shape
        except (ValueError, KeyError, TypeError):
            detail = r.text
        raise ToolError(f"Hakuba API {r.status_code} on {path}: {detail[:300]}")
    return r.json()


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


def public_tool(title: str):
    """Some directories read annotations.title while newer MCP clients read title."""
    annotations = ToolAnnotations(
        title=title, read_only_hint=True, destructive_hint=False, open_world_hint=True
    )
    return mcp.tool(title=title, annotations=annotations)


@public_tool("Find a place in Hakuba")
def search_place(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Find a hotel, station or any place in Hakuba by name (English or Japanese) or a
    Google Maps link. A category query such as 'coffee near Happo' or 'onsen' returns
    only places of that category, nearest first.

    Returns places with `coord` as a 'lat,lng' string, a stable `id`, and `category`
    (resorts, stops, food, stays, onsen, or null).
    """
    places = _get("/api/places/suggest", {"q": query, "limit": limit})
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
    top: int = 5,
) -> list[dict[str, Any]]:
    """Rank the Hakuba Valley resorts from an origin by ONE criterion and return the top ones.

    origin: 'lat,lng'. sort: walk_time (shortest walk first), new_snow
    (cm, today as the resort reports it, else the model's past 24 h), fresh_snow
    (cm, new_snow + half of the next 24 h), snow_depth (cm, reported by the resort, else
    the model's summit),
    lifts_open (share of lifts open, 0 to 1, as the resort reports today),
    runs (as each resort counts them), area (skiable ha),
    run_length (total run length, m), vertical (m), price (cheapest day ticket, JPY).
    Filters are optional. Each item gives resortId, walkMin, sortValue (in the sort's unit)
    and snow in cm: reportedDepthCm where the resort reports a depth, else the model
    estimate summitDepthCm; reportedNewSnowCm where the resort reports today's snowfall, else
    the model estimate newSnow24hCm. snowAsOf is the local time (JST) of the depth.
    """
    ranked = _get(
        "/api/rank",
        {
            "from": origin,
            "sort": sort,
            "nightSkiing": night_skiing,
            "hakubaValleyPass": hakuba_valley_pass,
            "maxWalkMin": max_walk_min,
        },
    )
    out: list[dict[str, Any]] = []
    for r in ranked[:top]:
        snow = _obj(r.get("snow"))
        depth = _obj(snow.get("depthCm"))
        out.append(
            {
                "rank": r["rank"],
                "resortId": r["resortId"],
                "name": r["name"],
                "sortValue": r["sortValue"],
                "walkMin": _min(r.get("walkS")),
                "reportedDepthCm": depth.get("reported"),
                "summitDepthCm": depth.get("summit"),
                "reportedNewSnowCm": _obj(snow.get("newSnowCm")).get("reported"),
                "newSnow24hCm": _obj(snow.get("newSnowCm")).get("past24h"),
                "snowAsOf": _to_minute(depth.get("asOf") or snow.get("asOf")),
            }
        )
    return out


@public_tool("Find upcoming shuttles")
def next_buses(
    origin: str,
    at: str | None = None,
    origin_name: str | None = None,
    per_resort: int = 2,
) -> dict[str, Any]:
    """Next Hakuba Valley shuttle buses from an origin to each reachable resort.

    origin: 'lat,lng'. at: ISO time like 2026-12-20T08:00:00+09:00 (default now, JST).
    origin_name: the hotel's name, so its own pickup stop counts as 0 min walk.
    Returns `status` (ok, no_service with `nextServiceDate` = first service day, or
    awaiting_review = timetable not checked yet),
    `basis` (published, or expected = projected from last season), and per resort the
    earliest options: board stop and its stable boardStopId, walkMin to it, departs/arrives
    (local time), rideMin.
    When `timed` is false the timetable has no time at the boarding stop or at the resort:
    `departs` is the time at `departsFrom`, which can be an earlier stop (the bus reaches the
    boarding stop later, at an unpublished time). Arrival and ride duration are unknown
    because the stop order may vary. `estimated` lists approximate road times for
    lines that print only the first stop time. No live positions are available.
    """
    res = _get("/api/bus/options", {"from": origin, "at": at, "name": origin_name})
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
    Returns `basis` (published, or expected = projected from last season) and per line:
    route, toward (the direction's last stop), rule (board_and_alight, board_only, or
    alight_only = the bus only drops off here, so `nextTimes` are arrivals), nextTimes
    (at most three, local HH:MM), lastTime, the service period, freeWithPass and adultJpy.
    Lines you can board come first. Empty nextTimes = no time is printed at this stop.
    """
    res = _get(f"/api/bus/stops/{stop_id}/lines", {"at": at})
    return {
        "stop": res["name"],
        "basis": res["basis"],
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
    time at each stop (null = no time printed there).
    """
    res = _get(f"/api/bus/lines/{route_id}", {"at": at})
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


def _resolve(place: str, resorts: list[dict[str, Any]]) -> str:
    """'lat,lng' passes through; a resort id becomes its main access point."""
    if "," in place:
        return place
    for resort in resorts:
        if resort["id"] == place:
            return _coord(resort["accessPoints"][0]["coord"])
    ids = ", ".join(r["id"] for r in resorts)  # so the agent's retry needs no guess
    raise ToolError(f"unknown place {place!r}: pass 'lat,lng' or a resort id: {ids}")


@public_tool("Estimate a walking route")
def route(origin: str, destination: str) -> dict[str, Any]:
    """Walking ETA between two places (Valhalla routing).

    origin / destination: 'lat,lng', or a resort id (e.g. 'happo-one') for its main base.
    Returns mode ("walk"), durationMin, distanceKm and a one-line summary of the way.
    """
    resorts: list[dict[str, Any]] = (
        [] if "," in origin and "," in destination else _get("/api/resorts")
    )
    endpoints = {"from": _resolve(origin, resorts), "to": _resolve(destination, resorts)}
    r = _get("/api/route", {"mode": "walk", **endpoints})
    return {
        "mode": r["mode"],  # "walk": says so to a client whose tool list still offers drive
        "durationMin": _min(r["durationS"]),
        "distanceKm": round(r["distanceM"] / 1000, 1),
        "summary": r.get("summary"),
    }


@public_tool("Check resort snow forecasts")
def snow_conditions() -> list[dict[str, Any]]:
    """Current snow depth, new snow and temperature for every Hakuba resort.

    Depth is what the resort reports (reportedDepthCm, measured at reportedDepthAt; the
    resort doesn't say if that is base or summit) or, only where nothing is reported, a
    model estimate (summitDepthCm, baseDepthCm). depthSource says which ("reported" or
    "model"), source names it and snowAsOf gives its time in Japan time, which can be hours
    old. reportedNewSnowCm is today's snowfall as the resort reports it, at newSnowAsOf: use it
    when it isn't null. newSnowPast24hCm, newSnowNext24hCm and newSnowNext72hCm are always model
    estimates: say so when you give one. temperatureC is a forecast for this hour
    at elevationM metres. null means unknown, not 0. No crowd data is included.
    """
    reports = _get("/api/snow")
    # the same values the web map and list show (the API's ResortSnow contract)
    contract = {c["resortId"]: c for c in _get("/api/snow/resorts")}
    out: list[dict[str, Any]] = []
    for s in reports:
        depth, new = _obj(s.get("depthCm")), _obj(s.get("newSnowCm"))
        c = contract.get(s["resortId"], {})
        out.append(
            {
                "resortId": s["resortId"],
                "summitDepthCm": depth.get("summit"),
                "baseDepthCm": depth.get("base"),
                "reportedNewSnowCm": new.get("reported"),
                "newSnowPast24hCm": new.get("past24h"),
                "newSnowNext24hCm": new.get("next24h"),
                "newSnowNext72hCm": new.get("next72h"),
                "reportedDepthCm": c.get("reportedDepthCm"),
                "reportedDepthAt": c.get("reportedDepthAt"),
                "depthSource": c.get("depthSource"),
                "source": c.get("source"),
                "snowAsOf": _to_minute(c.get("asOf") or s.get("asOf")),
                "newSnowSource": c.get("newSnowSource"),
                "newSnowAsOf": _to_minute(c.get("newSnowAsOf")),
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
3. Rank resorts with rank_resorts on the criterion that matters most (fresh_snow on a powder
   day, walk_time otherwise).
4. For the top pick, get next_buses from the origin (pass origin_name) and the walking route.
5. Answer with the resort, departure and arrival times and snow in cm, and say that bus
   times are timetable estimates, so check before leaving."""


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()

"""The error contract on the wire, for each of the 7 tools (SPEC-agent-tools, "Errors")."""

import ast
import asyncio
import json
from datetime import date
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from mcp.server.mcpserver.exceptions import ToolError

from hakuba_mcp import errors, remote, scope
from hakuba_mcp import server as s
from hakuba_mcp.errors import POLICY, ErrorCode, ToolFailure, breaker, code_of

ROOT = Path(__file__).parents[3]
ORIGIN = "36.69830,137.86190"
NAGANO = "36.64320,138.18860"  # the city's station
AT = "2027-01-12T21:00:00+09:00"
TOOLS: dict[str, dict[str, Any]] = {
    "search_place": {"query": "coffee near Happo"},
    "rank_resorts": {"origin": ORIGIN},
    "next_buses": {"origin": ORIGIN, "at": AT},
    "stop_lines": {"stop_id": "stop-hotel-hakuba"},
    "line_stops": {"route_id": "e2"},
    "route": {"origin": ORIGIN, "destination": "36.70179,137.83683"},
    "snow_conditions": {},
}


def call(tool: str, arguments: dict[str, Any]) -> tuple[bool, str]:
    """(isError, text) as an MCP client gets them from the public endpoint."""

    async def go() -> httpx.Response:
        transport = httpx.ASGITransport(app=remote.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://x.test") as c:
            return await c.post(
                "/mcp",
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "tools/call",
                    "params": {"name": tool, "arguments": arguments},
                },
                headers={"Accept": "application/json, text/event-stream"},
            )

    answer = asyncio.run(go()).json()
    assert "error" not in answer, "a tool failure is a result, not a JSON-RPC error"
    result = answer["result"]
    return bool(result.get("isError")), "\n".join(c["text"] for c in result["content"])


def assert_coded(tool: str, arguments: dict[str, Any], code: ErrorCode) -> str:
    is_error, text = call(tool, arguments)
    assert is_error, text
    assert code_of(text) is code, text
    assert "Next step: " in text
    return text


@pytest.fixture(autouse=True)
def no_admission_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    def admit(ip: str) -> bool:
        return True

    monkeypatch.setattr(remote, "admit", admit)  # test_remote covers it


@pytest.fixture
def api() -> Any:
    with respx.mock(base_url=s.API_URL, assert_all_called=False) as router:
        yield router


# --- faults, for every tool ---------------------------------------------------------------------


@pytest.mark.parametrize("tool", TOOLS)
@pytest.mark.parametrize("fault", [httpx.ReadTimeout("slow"), httpx.ConnectTimeout("slow")])
def test_a_timeout_is_upstream_timeout(api: respx.MockRouter, tool: str, fault: Exception) -> None:
    route = api.get().mock(side_effect=fault)
    assert_coded(tool, TOOLS[tool], ErrorCode.UPSTREAM_TIMEOUT)
    assert route.call_count == 1 + POLICY[ErrorCode.UPSTREAM_TIMEOUT].retries


@pytest.mark.parametrize("tool", TOOLS)
@pytest.mark.parametrize("status", [500, 502, 503])
def test_a_5xx_is_upstream_unavailable(api: respx.MockRouter, tool: str, status: int) -> None:
    route = api.get().respond(status, json={"error": "upstream_unavailable", "source": "photon"})
    assert_coded(tool, TOOLS[tool], ErrorCode.UPSTREAM_UNAVAILABLE)
    assert route.call_count == 1 + POLICY[ErrorCode.UPSTREAM_UNAVAILABLE].retries


@pytest.mark.parametrize("tool", TOOLS)
def test_an_unreachable_api_is_upstream_unavailable(api: respx.MockRouter, tool: str) -> None:
    api.get().mock(side_effect=httpx.ConnectError("refused"))
    text = assert_coded(tool, TOOLS[tool], ErrorCode.UPSTREAM_UNAVAILABLE)
    assert s.API_URL not in text


# `{}` where a list belongs iterates as nothing, so it once read as "no results"
@pytest.mark.parametrize("tool", TOOLS)
@pytest.mark.parametrize("body", ["<html>busy</html>", "", "null", "{}", '{"oops": 1}', "[1]"])
def test_a_malformed_answer_is_upstream_unavailable(
    api: respx.MockRouter, tool: str, body: str
) -> None:
    api.get().respond(200, text=body)
    assert_coded(tool, TOOLS[tool], ErrorCode.UPSTREAM_UNAVAILABLE)


@pytest.mark.parametrize("tool", TOOLS)
@pytest.mark.parametrize("code", list(ErrorCode))
def test_the_apis_own_code_is_kept(api: respx.MockRouter, tool: str, code: ErrorCode) -> None:
    status = 503 if code in errors.UPSTREAM else 404
    api.get().respond(status, json={"code": code, "message": "why"})
    assert_coded(tool, TOOLS[tool], code)


@pytest.mark.parametrize("tool", TOOLS)
@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 503, "json": {"code": "UPSTREAM_UNAVAILABLE", "retryAfterSeconds": 42}},
        {"status_code": 429, "json": {"error": "rate_limited"}, "headers": {"Retry-After": "42"}},
    ],
)
def test_the_apis_retry_after_reaches_the_model(
    api: respx.MockRouter, tool: str, answer: dict[str, Any]
) -> None:
    route = api.get().respond(**answer)
    text = assert_coded(tool, TOOLS[tool], ErrorCode.UPSTREAM_UNAVAILABLE)
    assert "retryAfterSeconds: 42" in text and "Wait 42 s" in text
    assert route.call_count == 1  # told to wait, so no second try


def test_a_retry_that_works_is_a_plain_answer(api: respx.MockRouter) -> None:
    good = {"mode": "walk", "durationS": 60, "distanceM": 100, "summary": "x"}
    api.get("/api/route").mock(
        side_effect=[httpx.ReadTimeout("slow"), httpx.Response(200, json=good)]
    )
    assert call("route", TOOLS["route"])[0] is False


def test_no_retry_without_time_for_it(
    api: respx.MockRouter, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(s, "TOOL_LIMIT_S", s.MIN_CALL_S - 1)
    route = api.get().mock(side_effect=httpx.ReadTimeout("slow"))
    assert_coded("route", TOOLS["route"], ErrorCode.UPSTREAM_TIMEOUT)
    assert route.call_count == 1


def test_a_tools_calls_and_retries_end_before_the_request_does() -> None:
    assert s.TOOL_LIMIT_S < remote.REQUEST_LIMIT_S


def test_refused_arguments_say_so_without_a_code(api: respx.MockRouter) -> None:
    api.get("/api/rank").respond(422, json={"detail": "from must be 'lat,lng'"})
    is_error, text = call("rank_resorts", {"origin": "abc"})
    assert is_error and code_of(text) is None
    assert "from must be 'lat,lng'" in text and "Next step: correct" in text


# --- circuit breaker ----------------------------------------------------------------------------


def test_the_breaker_opens_after_n_failed_calls_and_calls_nothing(api: respx.MockRouter) -> None:
    route = api.get().respond(502)
    for _ in range(errors.BREAKER_FAILURES):
        call("snow_conditions", {})
    made = route.call_count
    text = assert_coded("next_buses", TOOLS["next_buses"], ErrorCode.UPSTREAM_UNAVAILABLE)
    assert route.call_count == made
    assert "Not called" in text and "retryAfterSeconds: " in text


def test_an_answer_resets_the_breaker(api: respx.MockRouter) -> None:
    for _ in range(errors.BREAKER_FAILURES - 1):
        breaker.failed()
    api.get("/api/rank").respond(422, json={"detail": "bad"})  # it answered, so it is up
    with pytest.raises(ToolError):
        s.rank_resorts("abc")
    breaker.failed()
    breaker.check()


def test_the_breaker_closes_after_its_cooldown_and_keeps_sessions_apart() -> None:
    now = [0.0]
    b = errors.Breaker(lambda: now[0])
    with errors.in_session("a"):
        for _ in range(errors.BREAKER_FAILURES):
            b.failed()
        with pytest.raises(ToolFailure, match="retryAfterSeconds: 30"):
            b.check()
        with errors.in_session("b"):
            b.check()
        now[0] = errors.BREAKER_COOLDOWN_S
        b.check()  # one try
        b.failed()
        with pytest.raises(ToolFailure):
            b.check()


# --- nothing to give, by reason -----------------------------------------------------------------

BUS: dict[str, Any] = {
    "status": "ok",
    "nextServiceDate": None,
    "basis": "published",
    "newerSourcePending": False,
    "resorts": [],
}
FIRST = {
    "departsAt": "2027-01-13T07:40:00+09:00",
    "boardStopName": "Hotel Hakuba",
    "routeName": "Happo Line",
}


def test_service_ended_and_no_data_are_told_apart_by_the_apis_code(api: respx.MockRouter) -> None:
    route = api.get("/api/bus/options")
    route.respond(json=BUS | {"code": "SERVICE_ENDED", "nextFirstBus": FIRST})
    text = assert_coded("next_buses", TOOLS["next_buses"], ErrorCode.SERVICE_ENDED)
    assert "2027-01-12" in text and "2027-01-13T07:40 from Hotel Hakuba" in text

    route.respond(
        json=BUS | {"status": "no_service", "code": "NO_DATA", "nearestServiceDate": "2027-03-31"}
    )
    late = {"origin": ORIGIN, "at": "2027-04-10T09:00:00+09:00"}
    text = assert_coded("next_buses", late, ErrorCode.NO_DATA)
    assert "No shuttle runs on 2027-04-10" in text and "2027-03-31" in text


@pytest.mark.parametrize(("earlier", "code"), [(True, "SERVICE_ENDED"), (False, "NO_DATA")])
def test_without_a_code_the_start_of_the_day_tells_them_apart(
    api: respx.MockRouter, earlier: bool, code: str
) -> None:
    # production on 2026-12-27 answered 20:00 with "ok" and no bus, and nothing else
    def answer(request: httpx.Request) -> httpx.Response:
        midnight = request.url.params["at"] == "2027-01-12T00:00:00+09:00"
        found: list[dict[str, Any]] = (
            [{"resortId": "goryu", "options": [{}]}] if midnight and earlier else []
        )
        return httpx.Response(200, json=BUS | {"resorts": found})

    api.get("/api/bus/options").mock(side_effect=answer)
    assert_coded("next_buses", TOOLS["next_buses"], ErrorCode(code))


def test_an_unchecked_timetable_is_no_data(api: respx.MockRouter) -> None:
    api.get("/api/bus/options").respond(json=BUS | {"status": "awaiting_review"})
    text = assert_coded("next_buses", TOOLS["next_buses"], ErrorCode.NO_DATA)
    assert "not checked yet" in text


def test_a_time_without_an_offset_is_japan_time(api: respx.MockRouter) -> None:
    route = api.get("/api/bus/stops/x/lines").respond(404)
    assert_coded("stop_lines", {"stop_id": "x", "at": "2027-01-12T08:00"}, ErrorCode.NOT_FOUND)
    assert route.calls.last.request.url.params["at"] == "2027-01-12T08:00:00+09:00"


LINE: dict[str, Any] = {
    "routeId": "e2",
    "name": "Iwatake",
    "toward": "Iwatake",
    "rule": "board_only",
    "nextTimes": [],
    "lastTime": "10:14",
    "serviceFrom": "2026-12-18",
    "serviceTo": "2027-03-28",
    "freeWithPass": True,
    "adultJpy": 0,
}


def test_stop_lines_says_when_the_last_bus_has_gone(api: respx.MockRouter) -> None:
    stop = {"name": "Hotel Hakuba", "basis": "published"}
    route = api.get("/api/bus/stops/h/lines")
    route.respond(json=stop | {"lines": [LINE]})
    assert s.stop_lines("h", at=AT)["code"] == "SERVICE_ENDED"
    route.respond(json=stop | {"lines": [LINE | {"nextTimes": ["10:14"]}]})
    assert s.stop_lines("h", at=AT)["code"] is None
    route.respond(json=stop | {"lines": [LINE | {"lastTime": None}]})  # prints no time here
    assert s.stop_lines("h", at=AT)["code"] is None
    route.respond(json=stop | {"lines": []})
    assert_coded("stop_lines", {"stop_id": "h"}, ErrorCode.NO_DATA)


@pytest.mark.parametrize(("known", "code"), [(True, "NO_DATA"), (False, "NOT_FOUND")])
def test_a_line_that_does_not_run_that_day_is_not_an_unknown_line(
    api: respx.MockRouter, known: bool, code: str
) -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        if known and request.url.params["at"].startswith("2027-02-04"):  # the season's middle
            return httpx.Response(200, json=LINE)
        return httpx.Response(404, json={"detail": "no line 'e2' runs that day"})

    api.get("/api/bus/lines/e2").mock(side_effect=answer)
    api.get("/api/bus/season").respond(json={"start": "2026-12-12", "end": "2027-03-31"})
    summer = {"route_id": "e2", "at": "2027-07-01T09:00:00+09:00"}
    text = assert_coded("line_stops", summer, ErrorCode(code))
    assert ("runs 2026-12-18 to 2027-03-28" in text) is known


def test_every_line_runs_in_the_middle_of_its_season() -> None:
    """What `_no_line` relies on."""
    for season in (ROOT / "data/bus/timetables").iterdir():
        tables = [json.loads(p.read_text()) for p in season.glob("*.json")]
        tables = [t for t in tables if t["reviewed"] and not t.get("discontinued")]
        if not tables:
            continue
        start, end = min(t["validFrom"] for t in tables), max(t["validTo"] for t in tables)
        a, b = date.fromisoformat(start), date.fromisoformat(end)
        middle = (a + (b - a) / 2).isoformat()
        running = {t["routeId"] for t in tables if t["validFrom"] <= middle <= t["validTo"]}
        assert running == {t["routeId"] for t in tables}, season.name


def test_no_match_is_not_found(api: respx.MockRouter) -> None:
    api.get("/api/places/suggest").respond(json=[])
    text = assert_coded("search_place", {"query": "zzqqxx"}, ErrorCode.NOT_FOUND)
    assert "not that it doesn't exist" in text


def test_filters_that_no_resort_passes_are_not_found(api: respx.MockRouter) -> None:
    api.get("/api/rank").respond(json=[])
    assert_coded("rank_resorts", {"origin": ORIGIN, "max_walk_min": 1}, ErrorCode.NOT_FOUND)


def test_a_lost_snow_source_is_not_ten_resorts_that_did_not_report(api: respx.MockRouter) -> None:
    row = {"rank": None, "resortId": "goryu", "name": "G", "sortValue": None, "snow": None}
    api.get("/api/rank").respond(json=[row])
    for sort in s.SNOW_SORTS:
        args = {"origin": ORIGIN, "sort": sort}
        assert_coded("rank_resorts", args, ErrorCode.UPSTREAM_UNAVAILABLE)
    assert call("rank_resorts", {"origin": ORIGIN, "sort": "area"})[0] is False


def test_no_way_on_foot_is_not_found(api: respx.MockRouter) -> None:
    api.get("/api/route").respond(404, json={"error": "no_route"})
    assert_coded("route", TOOLS["route"], ErrorCode.NOT_FOUND)


def test_no_snow_report_is_no_data_and_a_missing_resort_a_broken_answer(
    api: respx.MockRouter,
) -> None:
    api.get("/api/snow/resorts").respond(json=[])
    api.get("/api/snow").respond(json=[])
    assert_coded("snow_conditions", {}, ErrorCode.NO_DATA)
    api.get("/api/snow").respond(json=[{"resortId": "goryu"}])
    assert_coded("snow_conditions", {}, ErrorCode.UPSTREAM_UNAVAILABLE)


# --- outside the valley -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("tool", "arguments"),
    [
        ("rank_resorts", {"origin": NAGANO}),
        ("next_buses", {"origin": NAGANO}),
        ("route", {"origin": NAGANO, "destination": "happo-one"}),
        ("route", {"origin": "happo-one", "destination": "Nagano Station"}),
    ],
)
def test_a_trip_from_nagano_is_refused_before_any_call(
    api: respx.MockRouter, tool: str, arguments: dict[str, Any]
) -> None:
    # production on 2026-12-27 gave a walk of 5 h and a shuttle from there
    assert_coded(tool, arguments, ErrorCode.OUT_OF_SCOPE)
    assert not api.calls


def place(name: str, name_ja: str | None = None) -> dict[str, Any]:
    coord = {"lat": 36.7, "lng": 137.86}
    return {"id": "x", "name": name, "nameJa": name_ja, "coord": coord}


@pytest.mark.parametrize("query", ["Nagano Station", "長野駅", "Nozawa Onsen", "Tokyo Station"])
def test_a_place_outside_is_out_of_scope_not_a_hakuba_lodge(
    api: respx.MockRouter, query: str
) -> None:
    # production on 2026-12-27 gave this village hall for "Nagano Station"
    api.get("/api/places/suggest").respond(json=[place("長野県白馬村どんぐり村")])
    assert_coded("search_place", {"query": query}, ErrorCode.OUT_OF_SCOPE)


@pytest.mark.parametrize(
    ("query", "name"),
    [
        ("Pension Matsumoto", "Pension Matsumoto"),  # a lodge that carries the name
        ("5000 Hokujo, Nagano 399-9301", "Address"),  # the prefecture, in a Hakuba address
        ("長野県北安曇郡白馬村北城", "Address"),
        ("Hakuba Tokyu Hotel", "Hakuba Tokyu Hotel"),
    ],
)
def test_a_place_in_the_valley_is_not_refused_for_its_words(
    api: respx.MockRouter, query: str, name: str
) -> None:
    api.get("/api/places/suggest").respond(json=[place(name)])
    assert call("search_place", {"query": query})[0] is False


def test_every_stop_and_resort_entrance_is_in_scope() -> None:
    data = ROOT / "data"
    stops: list[dict[str, Any]] = json.loads((data / "bus_stops.json").read_text())
    resorts: list[dict[str, Any]] = json.loads((data / "resorts.json").read_text())
    points: list[Any] = [x["coord"] for x in stops if x.get("coord")]
    points += [a["coord"] for r in resorts for a in r["accessPoints"]]
    assert len(points) > 50
    assert not [p for p in points if scope.outside_point(f"{p['lat']},{p['lng']}")]


# --- the contract itself ------------------------------------------------------------------------


def test_the_codes_are_the_apis() -> None:
    tree = ast.parse((ROOT / "services/api/src/hakuba_api/contract.py").read_text())
    enum = next(
        n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == ErrorCode.__name__
    )
    codes = [ast.literal_eval(n.value) for n in enum.body if isinstance(n, ast.Assign)]
    assert codes == list(ErrorCode) == list(POLICY)


def test_all_seven_tools_are_low_risk_and_read_only() -> None:
    tools = asyncio.run(s.mcp.list_tools())
    assert {t.name for t in tools} == set(TOOLS)
    for t in tools:
        assert t.meta == {"hakuba/risk": "low"}
        assert t.annotations and t.annotations.read_only_hint and not t.annotations.destructive_hint


# --- guard: no failure becomes an empty result ---------------------------------------------------


def _is_empty(node: ast.expr | None) -> bool:
    if node is None or (isinstance(node, ast.Constant) and not node.value):
        return True
    if isinstance(node, ast.List | ast.Tuple | ast.Set):
        return not node.elts
    if isinstance(node, ast.Dict):
        return not node.keys
    return isinstance(node, ast.Call) and not node.args and not node.keywords


def swallowed(source: str) -> list[str]:
    """Functions with an `except` that ends in nothing: an empty return, `pass` or `continue`."""
    found: list[str] = []
    tree = ast.parse(source)
    for fn in ast.walk(tree):
        if not isinstance(fn, ast.FunctionDef | ast.AsyncFunctionDef):
            continue
        for handler in (h for h in ast.walk(fn) if isinstance(h, ast.ExceptHandler)):
            last = handler.body[-1]
            if isinstance(last, ast.Pass | ast.Continue) or (
                isinstance(last, ast.Return) and _is_empty(last.value)
            ):
                found.append(fn.name)
    return found


# The only ones allowed, and why. Not a place for a new source of answers: raise there.
ALLOWED = {
    # they parse text and call nothing
    "hakuba_mcp/server.py": {"_seconds"},
    "hakuba_mcp/scope.py": {"outside_point"},
    "hakuba_api/bus/estimates.py": {"build_estimate_artifact", "duration"},  # offline build
    # optional: another engine or source still answers, and the caller fails if none does
    "hakuba_api/places/cascade.py": {"semantic_hits", "meili_hits"},
    "hakuba_api/snow/surfsnow.py": {"fetch_snow_quality"},
    "hakuba_api/snow/weathernews.py": {"fetch_spot_obs", "fetch_spot_fcst", "fetch_ameyuki_radar"},
    "hakuba_api/snow/router.py": {"get_snow_by_resort"},  # rank_resorts makes it an error
    # known gaps, each with a strict xfail in services/api/tests/test_failures_not_empty.py
    "hakuba_api/places/query.py": {"_from_url", "resolve_short_link"},  # _from_url parses text
    "hakuba_api/places/suggest.py": {"resolve_place", "_address_suggestions", "_photon_extra"},
}


def test_no_failure_is_swallowed_into_an_empty_result() -> None:
    for src in (ROOT / "services/mcp/src", ROOT / "services/api/src"):
        for path in src.rglob("*.py"):
            name = str(path.relative_to(src))
            assert set(swallowed(path.read_text())) <= ALLOWED.get(name, set()), name


def test_the_guard_catches_the_photon_mistake() -> None:
    bad = """
def suggest():
    try:
        return photon()
    except ReadTimeout as e:
        log.warning(e)
        return []
"""
    assert swallowed(bad) == ["suggest"]
    assert swallowed(bad.replace("return []", "raise")) == []

import ast
import asyncio
from pathlib import Path
from typing import get_args

import httpx
import pytest
import respx
from mcp.server.mcpserver.exceptions import ToolError

from hakuba_mcp import server as s

API = s.API_URL
ORIGIN = "36.69830,137.86190"

SNOW = {
    "resortId": "happo-one",
    "asOf": "2026-12-27T07:00:00+09:00",
    "depthCm": {"base": 40, "summit": 120, "source": "model"},
    "newSnowCm": {"past24h": 12.0, "past72h": 20.0, "next24h": 5.0, "next72h": 9.0},
}

RESORT_SNOW = {
    "resortId": "happo-one",
    "baseDepthCm": 40,
    "summitDepthCm": 120,
    "newSnowCm": 12.0,
    "temperatureC": -6.5,
    "elevationM": 1831,
    "source": "Open-Meteo model estimate",
    "asOf": "2026-12-27T07:00:00+09:00",
    "depthSource": "model",
    "reportedDepthCm": None,
    "reportedDepthAt": None,
    "newSnowSource": "Open-Meteo model estimate",
    "newSnowAsOf": "2026-12-27T07:00:00+09:00",
    "temperatureSource": "Weathernews forecast",
    "temperatureAsOf": "2026-12-27T07:00:00+09:00",
}


def ranked(i: int) -> dict[str, object]:
    return {
        "resortId": f"r{i}",
        "name": f"Resort {i}",
        "rank": i,
        "sortValue": 12.0,
        "walkS": 600,
        "walkDistanceM": 5000,
        "accessPointId": "x",
        "factors": {},
        "snow": SNOW,
    }


@respx.mock
def test_search_place_sends_query_and_returns_coord_string() -> None:
    route = respx.get(f"{API}/api/places/suggest").respond(
        json=[
            {
                "id": "osm:node/1",
                "name": "JR Hakuba Station",
                "nameJa": "白馬駅",
                "kind": "station",
                "coord": {"lat": 36.6956821, "lng": 137.8632682},
                "detail": "白馬村",
                "source": "photon",
            }
        ]
    )
    out = s.search_place("白馬駅", limit=3)
    assert route.calls.last.request.url.params == httpx.QueryParams(q="白馬駅", limit="3")
    assert out == [
        {
            "id": "osm:node/1",
            "name": "JR Hakuba Station",
            "nameJa": "白馬駅",
            "kind": "station",
            "coord": "36.69568,137.86327",
            "detail": "白馬村",
            "category": None,
        }
    ]


@respx.mock
def test_rank_resorts_maps_params_drops_none_and_trims() -> None:
    route = respx.get(f"{API}/api/rank").respond(json=[ranked(i) for i in range(1, 8)])
    out = s.rank_resorts(ORIGIN, sort="new_snow", night_skiing=True, top=3)
    params = route.calls.last.request.url.params
    assert dict(params) == {"from": ORIGIN, "sort": "new_snow", "nightSkiing": "true"}
    assert len(out) == 3
    assert out[0] == {
        "rank": 1,
        "resortId": "r1",
        "name": "Resort 1",
        "sortValue": 12.0,
        "walkMin": 10.0,
        "reportedDepthCm": None,
        "summitDepthCm": 120,
        "reportedNewSnowCm": None,
        "newSnow24hCm": 12.0,
        "snowAsOf": "2026-12-27T07:00",  # the API serves an older report in an outage
    }


@respx.mock
def test_rank_resorts_handles_missing_snow() -> None:
    item = ranked(1) | {"snow": None, "walkS": None}
    respx.get(f"{API}/api/rank").respond(json=[item])
    out = s.rank_resorts(ORIGIN)
    assert out[0]["walkMin"] is None
    assert out[0]["summitDepthCm"] is None
    assert out[0]["snowAsOf"] is None


@respx.mock
def test_next_buses_trims_options_to_minutes_and_local_times() -> None:
    option = {
        "boardStopId": "hotel-hakuba",
        "boardStopName": "Hotel Hakuba",
        "firstStopName": "Hakuba Hotel",  # timetable spelling: must not leak as another stop
        "walkS": 652,
        "departsAt": "2026-12-20T08:14:00+09:00",
        "arrivesAt": "2026-12-20T08:19:00+09:00",
        "rideS": 300,
        "routeName": "From Misorano",
        "timed": True,
        "rideStops": [{"stopId": "a"}],
    }
    route = respx.get(f"{API}/api/bus/options").respond(
        json={
            "status": "ok",
            "nextServiceDate": None,
            "basis": "expected",
            "newerSourcePending": False,
            "resorts": [{"resortId": "happo-one", "options": [option] * 4}],
        }
    )
    out = s.next_buses(ORIGIN, at="2026-12-20T08:00:00+09:00", origin_name="Hotel Hakuba")
    assert dict(route.calls.last.request.url.params) == {
        "from": ORIGIN,
        "at": "2026-12-20T08:00:00+09:00",
        "name": "Hotel Hakuba",
    }
    assert out["basis"] == "expected"
    opts = out["resorts"][0]["options"]
    assert len(opts) == 2
    assert opts[0] == {
        "boardStopId": "hotel-hakuba",
        "boardStop": "Hotel Hakuba",
        "walkMin": 10.9,
        "departs": "2026-12-20T08:14",
        "arrives": "2026-12-20T08:19",
        "rideMin": 5.0,
        "route": "From Misorano",
        "timed": True,
    }


@respx.mock
def test_next_buses_keeps_an_untimed_option_without_arrival() -> None:
    # production 2026-11-16 09:36 UTC: JR Hakuba has no published time on this trip, so the API
    # gives the last earlier one (at Iwatake) and arrivesAt/rideS null; [:16] on None crashed
    untimed = {
        "boardStopId": "jr-hakuba",
        "boardStopName": "JR Hakuba Station",
        "firstStopName": "Hakuba Iwatake Snow Field",
        "walkS": 0,
        "departsAt": "2026-12-20T15:18:00+09:00",
        "arrivesAt": None,
        "rideS": None,
        "routeName": "Hakuba Valley Line",
        "timed": False,
    }
    respx.get(f"{API}/api/bus/options").respond(
        json={
            "status": "ok",
            "nextServiceDate": None,
            "basis": "published",
            "newerSourcePending": False,
            "resorts": [{"resortId": "goryu", "options": [untimed]}],
        }
    )
    out = s.next_buses(ORIGIN)
    assert out["resorts"][0]["options"] == [
        {
            "boardStopId": "jr-hakuba",
            "boardStop": "JR Hakuba Station",
            "walkMin": 0.0,
            "departs": "2026-12-20T15:18",
            "departsFrom": "Hakuba Iwatake Snow Field",  # not the boarding stop: say so
            "arrives": None,
            "rideMin": None,
            "route": "Hakuba Valley Line",
            "timed": False,
        }
    ]


@respx.mock
def test_next_buses_names_the_times_that_are_road_time_estimates() -> None:
    # F/G print only their first stop's time; the API fills the rest from road time
    estimated = {
        "boardStopId": "meteor",
        "boardStopName": "Meteor",
        "firstStopName": "Meteor",
        "walkS": 0,
        "departsAt": "2026-12-20T08:05:00+09:00",
        "arrivesAt": "2026-12-20T08:18:00+09:00",
        "rideS": 780,
        "routeName": "From Misorano",
        "timed": True,
        "departureTimeSource": "estimated",
        "arrivalTimeSource": "estimated",
    }
    respx.get(f"{API}/api/bus/options").respond(
        json={
            "status": "ok",
            "nextServiceDate": None,
            "basis": "published",
            "newerSourcePending": False,
            "resorts": [{"resortId": "hakuba47", "options": [estimated]}],
        }
    )
    opt = s.next_buses(ORIGIN)["resorts"][0]["options"][0]
    assert opt["estimated"] == ["departs", "arrives"]


@respx.mock
def test_route_between_two_resorts_reads_the_resort_list_once() -> None:
    # each call can take the full timeout, and a request must end inside its 60 s limit
    resorts = respx.get(f"{API}/api/resorts").respond(
        json=[
            {"id": "happo-one", "accessPoints": [{"coord": {"lat": 36.70179, "lng": 137.83683}}]},
            {"id": "goryu", "accessPoints": [{"coord": {"lat": 36.66, "lng": 137.83}}]},
        ]
    )
    respx.get(f"{API}/api/route").respond(
        json={"mode": "walk", "durationS": 60, "distanceM": 100, "summary": "x"}
    )
    s.route("happo-one", "goryu")
    assert resorts.call_count == 1


@respx.mock
def test_route_resolves_resort_id_to_its_first_access_point() -> None:
    respx.get(f"{API}/api/resorts").respond(
        json=[{"id": "happo-one", "accessPoints": [{"coord": {"lat": 36.70179, "lng": 137.83683}}]}]
    )
    route = respx.get(f"{API}/api/route").respond(
        json={"mode": "walk", "durationS": 378, "distanceM": 2612, "summary": "via 白馬岳線"}
    )
    out = s.route(ORIGIN, "happo-one")
    assert dict(route.calls.last.request.url.params) == {
        "mode": "walk",
        "from": ORIGIN,
        "to": "36.70179,137.83683",
    }
    assert out == {
        "mode": "walk",
        "durationMin": 6.3,
        "distanceKm": 2.6,
        "summary": "via 白馬岳線",
    }


@respx.mock
def test_route_unknown_resort_id_lists_the_valid_ids() -> None:
    # an agent guessed 'hakuba47-goryu' in the eval; the error should say what to pass instead
    respx.get(f"{API}/api/resorts").respond(json=[{"id": "goryu"}, {"id": "hakuba47"}])
    with pytest.raises(ToolError) as e:
        s.route("hakuba47-goryu", ORIGIN)
    assert str(e.value) == (
        "NOT_FOUND: unknown place 'hakuba47-goryu'. Next step: "
        "Pass 'lat,lng' (search_place gives it) or a resort id: goryu, hakuba47"
    )


@respx.mock
def test_snow_conditions_trims_each_resorts_snow() -> None:
    respx.get(f"{API}/api/snow").respond(json=[SNOW])
    respx.get(f"{API}/api/snow/resorts").respond(json=[RESORT_SNOW])
    out = s.snow_conditions()
    assert out == [
        {
            "resortId": "happo-one",
            "summitDepthCm": 120,
            "baseDepthCm": 40,
            "reportedNewSnowCm": None,
            "newSnowPast24hCm": 12.0,
            "newSnowNext24hCm": 5.0,
            "newSnowNext72hCm": 9.0,
            "reportedDepthCm": None,
            "reportedDepthAt": None,
            "depthSource": "model",
            "source": "Open-Meteo model estimate",
            "snowAsOf": "2026-12-27T07:00",
            "newSnowSource": "Open-Meteo model estimate",
            "newSnowAsOf": "2026-12-27T07:00",
            "temperatureC": -6.5,
            "elevationM": 1831,
            "temperatureSource": "Weathernews forecast",
        }
    ]


@respx.mock
def test_a_reported_depth_reaches_both_snow_tools_with_its_own_time() -> None:
    depth = {
        "base": None,
        "summit": None,
        "source": "reported",
        "reported": 70,
        "asOf": "2026-12-27T06:05:00+09:00",
    }
    snow = SNOW | {"depthCm": depth}
    contract = RESORT_SNOW | {
        "baseDepthCm": None,
        "summitDepthCm": None,
        "reportedDepthCm": 70,
        "reportedDepthAt": "黒菱",
        "depthSource": "reported",
        "source": "Reported by the resort (hakubavalley.com)",
        "asOf": "2026-12-27T06:05:00+09:00",
    }
    respx.get(f"{API}/api/snow").respond(json=[snow])
    respx.get(f"{API}/api/snow/resorts").respond(json=[contract])
    respx.get(f"{API}/api/rank").respond(json=[ranked(1) | {"snow": snow}])

    conditions, best = s.snow_conditions()[0], s.rank_resorts(ORIGIN)[0]

    assert conditions["reportedDepthCm"] == best["reportedDepthCm"] == 70
    assert conditions["summitDepthCm"] is None and best["summitDepthCm"] is None
    assert conditions["snowAsOf"] == best["snowAsOf"] == "2026-12-27T06:05"
    assert conditions["depthSource"] == "reported"


@respx.mock
def test_http_error_detail_becomes_tool_error() -> None:
    respx.get(f"{API}/api/rank").respond(422, json={"detail": "from must be 'lat,lng'"})
    with pytest.raises(ToolError, match=r"422 on /api/rank: from must be 'lat,lng'"):
        s.rank_resorts("abc")


@respx.mock
def test_non_json_error_body_becomes_tool_error() -> None:
    respx.get(f"{API}/api/snow").respond(502, text="Bad Gateway")
    with pytest.raises(ToolError, match="502 on /api/snow: Bad Gateway"):
        s.snow_conditions()


@respx.mock
def test_unreachable_api_becomes_tool_error() -> None:
    respx.get(f"{API}/api/snow").mock(side_effect=httpx.ConnectError("refused"))
    with pytest.raises(ToolError, match="not reachable") as exc:
        s.snow_conditions()
    assert API not in str(exc.value)


@respx.mock
def test_tool_error_survives_mcp_call_tool() -> None:
    respx.get(f"{API}/api/rank").respond(422, json={"detail": "bad from"})
    with pytest.raises(ToolError, match="bad from"):
        asyncio.run(s.mcp.call_tool("rank_resorts", {"origin": "abc"}))


def test_server_lists_seven_read_only_tools_and_the_prompt() -> None:
    tools = asyncio.run(s.mcp.list_tools())
    assert {t.name for t in tools} == {
        "search_place",
        "rank_resorts",
        "next_buses",
        "route",
        "snow_conditions",
        "stop_lines",
        "line_stops",
    }
    assert all(t.annotations and t.annotations.read_only_hint for t in tools)
    prompts = asyncio.run(s.mcp.list_prompts())
    assert [p.name for p in prompts] == ["plan_ski_day"]


def test_sort_keys_match_the_api() -> None:
    # services/mcp does not depend on hakuba-api, so read its SortKey from the source
    rank_py = Path(__file__).parents[2] / "api/src/hakuba_api/ranking.py"
    tree = ast.parse(rank_py.read_text())
    literal = next(
        n.value
        for n in tree.body
        if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", None) == "SortKey"
    )
    assert isinstance(literal, ast.Subscript) and isinstance(literal.slice, ast.Tuple)
    api_keys = [ast.literal_eval(e) for e in literal.slice.elts]
    assert list(get_args(s.SortKey)) == api_keys


@respx.mock
def test_stop_lines_keeps_the_rule_and_next_times() -> None:
    respx.get(f"{API}/api/bus/stops/stop-hotel-hakuba/lines").respond(
        json={
            "stopId": "stop-hotel-hakuba",
            "name": "Hotel Hakuba",
            "basis": "published",
            "lines": [
                {
                    "routeId": "e2",
                    "lineId": "line-e",
                    "name": "Iwatake via Happo",
                    "kind": "day",
                    "toward": "Hakuba Iwatake Snow Field",
                    "rule": "board_only",
                    "nextTimes": ["08:14", "09:14", "10:14"],
                    "lastTime": "10:14",
                    "serviceFrom": "2026-12-19",
                    "serviceTo": "2027-03-22",
                    "freeWithPass": True,
                    "adultJpy": 500,
                    "sourceUrl": None,
                }
            ],
        }
    )
    out = s.stop_lines("stop-hotel-hakuba", at="2027-01-12T08:00:00+09:00")
    assert out["lines"][0] == {
        "routeId": "e2",
        "route": "Iwatake via Happo",
        "toward": "Hakuba Iwatake Snow Field",
        "rule": "board_only",
        "nextTimes": ["08:14", "09:14", "10:14"],
        "lastTime": "10:14",
        "service": "2026-12-19..2027-03-22",
        "freeWithPass": True,
        "adultJpy": 500,
    }


@respx.mock
def test_line_stops_reports_an_unknown_line_as_a_tool_error() -> None:
    respx.get(f"{API}/api/bus/lines/zz9").respond(404, json={"detail": "no line 'zz9'"})
    respx.get(f"{API}/api/bus/season").respond(json={"start": "2026-12-12", "end": "2027-03-31"})
    with pytest.raises(ToolError, match="NOT_FOUND: No line"):
        s.line_stops("zz9")

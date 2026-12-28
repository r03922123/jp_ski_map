import ast
import asyncio
import json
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
def test_search_place_passes_near_and_refuses_one_outside_the_valley() -> None:
    place = {"id": "x", "name": "Sato no Yu", "coord": {"lat": 36.7, "lng": 137.86}}
    route = respx.get(f"{API}/api/places/suggest").respond(json=[place])
    s.search_place("onsen", near=ORIGIN)
    assert route.calls.last.request.url.params["near"] == ORIGIN
    with pytest.raises(ToolError, match="OUT_OF_SCOPE"):
        s.search_place("onsen", near="36.6432,138.1886")  # Nagano station


@respx.mock
def test_rank_resorts_maps_params_drops_none_and_trims() -> None:
    source = "Reported by the resort (hakubavalley.com)"
    new = {"reported": 12.0, "provider": source, "asOf": "2026-12-27T07:00:00+09:00"}
    fresh = SNOW | {"newSnowCm": new}
    route = respx.get(f"{API}/api/rank").respond(
        json=[ranked(i) | {"snow": fresh} for i in range(1, 8)]
    )
    out = s.rank_resorts(ORIGIN, sort="new_snow", night_skiing=True, top=3)
    params = route.calls.last.request.url.params
    assert dict(params) == {"from": ORIGIN, "sort": "new_snow", "nightSkiing": "true"}
    assert len(out) == 3
    assert (out[0]["rank"], out[0]["resortId"], out[0]["walkMin"]) == (1, "r1", 10.0)
    assert out[0]["newSnowCm"]["value"] == out[0]["sortValue"] == 12.0


@respx.mock
def test_rank_resorts_handles_missing_snow() -> None:
    item = ranked(1) | {"snow": None, "walkS": None}
    respx.get(f"{API}/api/rank").respond(json=[item])
    out = s.rank_resorts(ORIGIN)
    assert out[0]["walkMin"] is None
    assert out[0]["depthCm"]["value"] is None and "modelEstimate" not in out[0]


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


ADAM, NAKIYAMA = "36.70179,137.83683", "36.69824,137.83881"
ESCAL, IIMORI = "36.66293,137.83667", "36.66858,137.83895"


def coord(at: str) -> dict[str, float]:
    lat, lng = at.split(",")
    return {"lat": float(lat), "lng": float(lng)}


RESORTS = [
    {
        "id": rid,
        "accessPoints": [{"name": {"en": name}, "coord": coord(at)} for name, at in entrances],
    }
    for rid, entrances in (
        ("happo-one", [("Adam Gondola", ADAM), ("Nakiyama Slope", NAKIYAMA)]),
        ("goryu", [("Escal Plaza", ESCAL), ("Iimori", IIMORI)]),
    )
]


def walks(seconds: dict[tuple[str, str], int]) -> respx.Route:
    """`/api/route` answering by its two ends; a pair not listed has no way on foot."""
    respx.get(f"{API}/api/resorts").respond(json=RESORTS)

    def answer(request: httpx.Request) -> httpx.Response:
        q = request.url.params
        s_ = seconds.get((q["from"], q["to"]))
        if s_ is None:
            return httpx.Response(404, json={"error": "no_route"})
        body = {"mode": q["mode"], "durationS": s_, "distanceM": 4100, "summary": "via 国道148号"}
        return httpx.Response(200, json=body)

    return respx.get(f"{API}/api/route").mock(side_effect=answer)


@respx.mock
def test_route_takes_a_resorts_nearest_entrance_and_names_it() -> None:
    # production 2026-12-28 from JR Hakuba: 56.3 min to Escal Plaza, and rank_resorts said 48.6
    walks({(ORIGIN, ESCAL): 3378, (ORIGIN, IIMORI): 2918})
    assert s.route(ORIGIN, "goryu") == {
        "mode": "walk",
        "durationMin": 48.6,
        "distanceKm": 4.1,
        "summary": "via 国道148号",
        "destinationEntrance": "Iimori",
    }


@respx.mock
def test_route_from_a_resort_starts_at_its_nearest_entrance() -> None:
    walks({(ADAM, ORIGIN): 1800, (NAKIYAMA, ORIGIN): 1900})
    out = s.route("happo-one", ORIGIN)
    assert (out["durationMin"], out["originEntrance"]) == (30.0, "Adam Gondola")
    assert "destinationEntrance" not in out


@respx.mock
def test_route_between_two_resorts_takes_the_best_pair() -> None:
    walks({(ADAM, ESCAL): 90, (ADAM, IIMORI): 80, (NAKIYAMA, ESCAL): 70, (NAKIYAMA, IIMORI): 60})
    out = s.route("happo-one", "goryu")
    assert (out["originEntrance"], out["destinationEntrance"]) == ("Nakiyama Slope", "Iimori")
    # each call can take the full timeout, and a request must end inside its 60 s limit
    assert respx.calls.call_count == 1 + 4


@respx.mock
def test_route_skips_an_entrance_with_no_way_and_fails_only_without_any() -> None:
    walks({(ORIGIN, ESCAL): 3378})
    assert s.route(ORIGIN, "goryu")["destinationEntrance"] == "Escal Plaza"
    with pytest.raises(ToolError, match="NOT_FOUND: No walking way joins these two points"):
        s.route(ORIGIN, "happo-one")


@respx.mock
def test_route_fails_rather_than_guess_when_one_entrance_could_not_be_checked() -> None:
    respx.get(f"{API}/api/resorts").respond(json=RESORTS)
    good = {"mode": "walk", "durationS": 3378, "distanceM": 4800, "summary": "x"}
    respx.get(f"{API}/api/route", params={"to": ESCAL}).respond(json=good)
    respx.get(f"{API}/api/route", params={"to": IIMORI}).respond(503)
    with pytest.raises(ToolError, match="UPSTREAM_UNAVAILABLE"):
        s.route(ORIGIN, "goryu")


@respx.mock
def test_route_between_coordinates_makes_one_call_and_names_no_entrance() -> None:
    walks({(ORIGIN, IIMORI): 2918})
    out = s.route(ORIGIN, IIMORI)
    assert set(out) == {"mode", "durationMin", "distanceKm", "summary"}
    assert respx.calls.call_count == 1


@pytest.mark.parametrize(
    ("tool", "arguments"),
    [
        ("rank_resorts", {"top": 0}),
        ("rank_resorts", {"top": -1}),
        ("rank_resorts", {"top": 11}),
        ("next_buses", {"per_resort": 0}),
        ("next_buses", {"per_resort": -1}),
        ("next_buses", {"per_resort": 4}),
    ],
)
@respx.mock
def test_a_count_out_of_range_is_refused_before_any_call(
    tool: str, arguments: dict[str, int]
) -> None:
    (name,) = arguments
    with pytest.raises(ToolError, match=name):
        asyncio.run(s.mcp.call_tool(tool, {"origin": ORIGIN} | arguments))
    assert respx.calls.call_count == 0


def test_the_count_limits_are_the_catalogs_and_the_apis() -> None:
    root = Path(__file__).parents[3]
    assert len(json.loads((root / "data/resorts.json").read_text())) == s.RESORTS
    query = (root / "services/api/src/hakuba_api/bus/query.py").read_text()
    assert f"MAX_OPTIONS_PER_RESORT = {s.BUSES_PER_RESORT}\n" in query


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

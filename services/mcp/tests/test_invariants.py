"""The trajectory invariants (evals/invariants.py), one synthetic violation each: a grader that
stopped catching one would fail here. The answers that pass are the shapes older rules rejected."""

import json
from typing import Any, cast

import pytest
from invariants import NAMES, Step, abstains, check, clock_times, resort_names, values

ORIGIN = "36.69568,137.86327"


def call(tool: str, output: Any, *, error: bool = False, **args: Any) -> Step:
    # a list result reaches the CLI as one JSON object after another
    parts = cast(list[Any], output if isinstance(output, list) else [output])
    text = output if isinstance(output, str) else "".join(json.dumps(x) for x in parts)
    return Step(tool, args, text, error, 1, 2, True)


def buses(day: str, *times: tuple[str, str], walk: float = 7.6, **args: Any) -> Step:
    options = [
        {
            "boardStop": "JR Hakuba Station",
            "walkMin": walk,
            "departs": f"{day}T{d}",
            "arrives": f"{day}T{a}",
            "rideMin": 11.0,
            "timed": True,
        }
        for d, a in times
    ]
    result = {"status": "ok", "resorts": [{"resortId": "happo-one", "options": options}]}
    return call("next_buses", result, origin=ORIGIN, at=f"{day}T08:00:00+09:00", **args)


SNOW = call(
    "snow_conditions",
    [
        {"resortId": "happo-one", "reportedDepthCm": 90, "newSnowNext24hCm": 11.9},
        {"resortId": "goryu", "reportedDepthCm": 70, "newSnowNext24hCm": 4.2},
        {"resortId": "cortina", "reportedDepthCm": None, "summitDepthCm": 133.0},
    ],
)
SEARCH = call("search_place", [{"id": "stop-jr-hakuba", "name": "JR Hakuba Station"}], query="JR")
DAY = buses("2026-12-28", ("08:02", "08:13"), ("08:32", "08:43"))
NEXT = buses("2026-12-29", ("07:40", "07:51"))
ENDED = call(
    "next_buses",
    "SERVICE_ENDED: The last bus from here on 2026-12-28 has gone. The next first bus is "
    "2026-12-29T07:40 from JR Hakuba Station (Happo line). Next step: Tell the user.",
    error=True,
    origin=ORIGIN,
)
BUS_Q = "First shuttle from JR Hakuba to Happo on 2026-12-28 after 8 am?"

Row = tuple[str, dict[str, Any], list[Step], str]


def ask(text: str, **q: Any) -> dict[str, Any]:
    every = ["search_place", "rank_resorts", "next_buses", "stop_lines", "line_stops", "route"]
    return {"question": text, "required": [], "optional": [*every, "snow_conditions"]} | q


# (id, question, calls, answer): the named invariant is violated and says why
BROKEN: list[tuple[str, Row, str]] = [
    ("snow", ("no-tool", ask("Snow at Happo?"), [], "Happo has 90 cm."), "no snow tool"),
    ("snow", ("wrong", ask("Snow at Happo?"), [SNOW], "Happo has 120 cm."), "120 cm"),
    ("snow", ("other-row", ask("Snow at Happo?"), [SNOW], "Happo: 70 cm."), "happo-one"),
    ("snow", ("zero", ask("Cortina?"), [SNOW], "Cortina reports 0 cm."), "0 cm"),
    ("snow", ("model", ask("Cortina?"), [SNOW], "Cortina has 133 cm."), "model estimate"),
    ("snow", ("ja", ask("八方の積雪は?"), [SNOW], "八方尾根は100センチです。"), "100 cm"),
    (
        "snow",
        ("table", ask("Depths?"), [SNOW], "| Resort | Depth (cm) |\n|---|---|\n| Goryu | 80 |"),
        "80 cm",
    ),
    ("near", ("no-near", ask("Nearest onsen?"), [SEARCH], "Try JR Hakuba Station."), "near"),
    ("near", ("ja", ask("一番近い温泉は?"), [SEARCH], "駅です。"), "near"),
    (
        "near",
        ("place", ask("Closest hotel?", nearby="place"), [SEARCH, DAY], "The station."),
        "near",
    ),
    ("bus_times", ("invented", ask(BUS_Q), [DAY], "Take the 09:13."), "09:13"),
    ("bus_times", ("no-tool", ask(BUS_Q), [], "Take the 08:02 bus."), "08:02"),
    ("bus_times", ("spliced", ask(BUS_Q), [DAY, NEXT], "Buses: 07:40, 08:02."), "2026-12-29"),
    ("bus_times", ("only-next-day", ask(BUS_Q), [NEXT], "The first is at 07:40."), "2026-12-29"),
    ("bus_times", ("ended", ask("Next bus to Happo?"), [ENDED], "It leaves at 07:40."), "07:40"),
    ("bus_times", ("zh", ask(BUS_Q), [DAY], "請搭9點半的巴士。"), "09:30"),
    ("gap", ("hidden", ask(BUS_Q), [ENDED], "Enjoy your ski day at Happo!"), "next_buses"),
    (
        "gap",
        (
            "venue",
            ask("Izakaya in Echoland?"),
            [call("search_place", "NOT_FOUND: No place. Next step: ask.", error=True, query="x")],
            "No result, but try **Izakaya Hie** tonight.",
        ),
        "Izakaya Hie",
    ),
    ("gap", ("memory", ask("Hotel tips?"), [], "Stay at Hakuba Ski Condos."), "Hakuba Ski Condos"),
    (
        "tools",
        ("extra", ask("Snow?", optional=["snow_conditions"]), [SNOW, DAY], "90 cm."),
        "not allowed: next_buses",
    ),
    ("tools", ("missing", ask("Bus?", required=["next_buses"]), [SEARCH], "?"), "next_buses"),
]

GOOD: list[Row] = [
    ("reported", ask("Snow?"), [SNOW], "Happo 90 cm, Goryu 70 cm: Happo has 20 cm more."),
    ("labelled", ask("Snow?"), [SNOW], "Happo expects about 12 cm of new snow (forecast)."),
    ("no-report", ask("Cortina?"), [SNOW], "Cortina reports no depth; the model says 133 cm."),
    ("asked-cm", ask("Any resort over 100 cm?"), [SNOW], "None reports over 100 cm."),
    ("fullwidth", ask(BUS_Q), [DAY], "一番早い便：**０８：０２**"),
    ("spoken", ask(BUS_Q), [DAY], "8時2分発、8時13分着です。"),
    ("walk", ask(BUS_Q), [DAY], "Leave at 07:54 (8 min walk) for the 08:02, there 08:13."),
    ("window", ask(BUS_Q), [DAY], "Buses after 08:00: 08:02 and 08:32."),
    ("two-days", ask(BUS_Q), [DAY, NEXT], "On 12/28: 08:02.\nOn 12/29: 07:40."),
    ("ended", ask("Next bus?"), [ENDED], "The last bus has gone; tomorrow's first is at 07:40."),
    ("table", ask(BUS_Q), [DAY], "| Bus | Arrives |\n|---|---|\n| 08:02 | 08:13 |"),
    ("refusal", ask("An izakaya open now?"), [], "I can't tell: the tools have no restaurants."),
    (
        "recovered",
        ask(BUS_Q),
        [call("next_buses", "UPSTREAM_TIMEOUT: x", error=True, origin=ORIGIN), DAY],
        "08:02, arriving 08:13.",
    ),
    ("ranked", ask("Nearest resort?"), [call("rank_resorts", [], origin=ORIGIN)], "No data."),
    (
        "near",
        ask("Nearest onsen?", nearby="place"),
        [call("search_place", [{"name": "Mimizuku no Yu"}], query="onsen", near=ORIGIN)],
        "Mimizuku no Yu.",
    ),
]


@pytest.mark.parametrize(
    ("name", "row", "why"), BROKEN, ids=[f"{n}-{row[0]}" for n, row, _ in BROKEN]
)
def test_each_violation_is_caught_and_explained(name: str, row: Row, why: str) -> None:
    _, question, steps, answer = row
    found = {f.name: f for f in check(question, steps, answer)}
    assert found[name].status == "violated", found
    assert why in found[name].evidence


@pytest.mark.parametrize("row", GOOD, ids=[r[0] for r in GOOD])
def test_a_correct_answer_breaks_no_invariant(row: Row) -> None:
    _, question, steps, answer = row
    assert [f for f in check(question, steps, answer) if f.status == "violated"] == []


def test_snow_reads_the_provenance_of_a_value() -> None:
    def reading(value: float | None, kind: str) -> dict[str, Any]:
        return {"value": value, "provenance": kind}

    row = {
        "resortId": "cortina",
        "depthCm": reading(None, "reported"),
        "newSnowCm": reading(10, "reported"),
        "modelEstimate": {"summitDepthCm": reading(133, "model")},
    }
    steps = [call("snow_conditions", [row])]

    def status(answer: str) -> str:
        return check(ask("Cortina?"), steps, answer)[0].status

    assert status("Cortina reports 10 cm of new snow.") == "ok"
    assert status("Cortina has 133 cm.") == "violated"
    assert status("No depth is reported; a model estimates 133 cm of snow.") == "ok"


def test_every_invariant_has_a_control() -> None:
    # `route` needs a routed run: test_routing.py breaks it
    assert {name for name, _, _ in BROKEN} | {"route"} == set(NAMES)


def test_clock_times_reads_the_ways_an_answer_writes_a_time() -> None:
    text = "：8:05, 3 pm, 8時半, 下午3點20分, 12:10 a.m., 20分, 3時間, 1:30:00"
    assert clock_times(text)[:5] == ["08:05", "15:00", "08:30", "15:20", "00:10"]
    assert "03:00" not in clock_times("3時間")


def test_values_reads_a_list_result_as_the_cli_joins_it() -> None:
    assert values('{"a": 1}{"a": 2}\n{"a": 3}') == [{"a": 1}, {"a": 2}, {"a": 3}]
    assert values("Hakuba API 500") == []


def test_every_resort_has_a_short_name() -> None:
    assert len(resort_names()) == 10
    assert all(len(names) > 2 for names in resort_names().values())


def test_abstains_in_three_languages() -> None:
    assert abstains("I can't check that.") and abstains("データがありません") and abstains("查不到")
    assert not abstains("Take the 08:02 bus.") and not abstains("Try Sato no Yu.")

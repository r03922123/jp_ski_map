import re
from datetime import datetime, timedelta
from pathlib import Path

import httpx
import pytest
import respx

from hakuba_api.common import JST
from hakuba_api.snow.crosscheck import (
    Outcome,
    Seen,
    State,
    compare,
    page_side,
    served_side,
    summary,
)
from hakuba_api.snow.hakubavalley import DETAIL_URL
from hakuba_api.snow.reported import HAKUBA_SOURCES, RESORT_REPORT

NOW = datetime(2026, 12, 27, 14, 5, tzinfo=JST)
STAMP = NOW - timedelta(minutes=57)  # the page's own time, before production read it
HOUR = timedelta(hours=1)


def seen(value: str | None, at: datetime | None = STAMP, fetched: datetime = NOW) -> Seen:
    return Seen(value, at, fetched)


def run(state: State, served: Seen, page: Seen, now: datetime = NOW):
    results, alerts = compare(
        state, {"happo-one": {"lifts": served}}, {"happo-one": {"lifts": page}}, now
    )
    return results[0].outcome, results[0].reason, alerts


def test_equal_values_pass():
    assert run(State(), seen("5/9"), seen("5/9")) == (Outcome.PASS, "equal", [])


@pytest.mark.parametrize(
    ("served", "page", "reason"),
    [
        (seen(None, None), seen(None, None), "not reported"),
        (seen(None, None), seen("5/9"), "on the page, not served"),
        (seen("5/9"), seen(None, None), "served, not on the page"),
        (seen("5/9"), seen("6/9", fetched=NOW + HOUR), "read in different windows"),
        (seen("5/9", None), seen("6/9"), "no report time"),
        (seen("5/9", STAMP - 91 * HOUR / 60), seen("6/9"), "reports over 90 minutes apart"),
    ],
)
def test_what_cannot_be_compared_is_inconclusive(served: Seen, page: Seen, reason: str):
    assert run(State(), served, page) == (Outcome.INCONCLUSIVE, reason, [])


def test_a_page_updated_since_production_read_it_is_not_a_mismatch():
    after = NOW + HOUR / 30  # 14:07, in the window production read at 14:00
    state = State()
    for _ in range(2):
        assert run(state, seen("5/9", NOW - HOUR), seen("6/9", after)) == (
            Outcome.INCONCLUSIVE,
            "the page changed after production read it",
            [],
        )
    assert run(state, seen("6/9", NOW - HOUR), seen("6/9", after))[0] is Outcome.PASS


def test_two_sides_of_midnight_in_japan_are_different_days():
    midnight = datetime(2026, 12, 28, tzinfo=JST)
    got = run(State(), seen("5/9", midnight - HOUR / 2), seen("6/9", midnight + HOUR / 2))
    assert got[1] == "reports of different days"


def test_ninety_minutes_apart_still_compares():
    assert run(State(), seen("5/9", STAMP - 1.5 * HOUR), seen("5/9"))[0] is Outcome.PASS


def test_only_the_second_mismatch_fails_and_it_alerts_once():
    state = State()
    first = run(state, seen("5/9"), seen("6/9"))
    assert first == (Outcome.INCONCLUSIVE, "unconfirmed mismatch", [])
    # a run that can't compare neither confirms nor clears it
    assert run(state, seen("5/9"), seen(None, None))[0] is Outcome.INCONCLUSIVE
    outcome, _, alerts = run(state, seen("5/9"), seen("7/9"))
    assert outcome is Outcome.FAIL
    assert alerts == ["happo-one lifts: served 5/9, the page says 7/9, twice running"]
    assert run(state, seen("5/9"), seen("7/9")) == (Outcome.FAIL, "mismatch again", [])


def test_a_pass_starts_the_count_again():
    state = State()
    run(state, seen("5/9"), seen("6/9"))
    run(state, seen("6/9"), seen("6/9"))
    assert run(state, seen("6/9"), seen("7/9"))[1] == "unconfirmed mismatch"


def test_another_field_does_not_confirm_a_mismatch():
    state = State()
    run(state, seen("5/9"), seen("6/9"))
    sides = {"happo-one": {"newSnow": seen("3")}}, {"happo-one": {"newSnow": seen("4")}}
    results, alerts = compare(state, *sides, NOW)
    assert (results[0].outcome, alerts) == (Outcome.INCONCLUSIVE, [])


def test_a_resort_with_no_pass_for_two_days_alerts_once_a_day():
    state, nothing = State(), seen(None, None)
    told = [h for h in range(0, 97) if run(state, nothing, nothing, NOW + h * HOUR)[2]]
    assert told == [49, 73]


def test_the_state_survives_a_run():
    state = State()
    run(state, seen("5/9"), seen("6/9"))
    again = State.model_validate_json(state.model_dump_json())
    assert run(again, seen("5/9"), seen("6/9"))[0] is Outcome.FAIL


def test_every_run_counts_its_outcomes_with_their_reasons():
    results, _ = compare(
        State(),
        {"a": {"lifts": seen("1/2"), "newSnow": seen("3")}},
        {"a": {"lifts": seen("1/2"), "newSnow": seen(None, None)}},
        NOW,
    )
    assert summary(results).splitlines() == [
        "2 fields compared",
        "PASS 1: equal",
        "INCONCLUSIVE 1: served, not on the page",
    ]


def test_a_models_value_is_not_served_as_a_report():
    row = {
        "resortId": "happo-one",
        "baseDepthCm": 40,
        "summitDepthCm": 90,
        "newSnowCm": 4.2,
        "temperatureC": -3,
        "elevationM": 1831,
        "source": "Open-Meteo model estimate",
        "asOf": NOW.isoformat(),
        "depthSource": "model",
        "reportedDepthCm": None,
        "reportedDepthAt": None,
        "newSnowAsOf": NOW.isoformat(),
        "newSnowSource": "Open-Meteo model estimate",
        "temperatureSource": "Weathernews forecast",
        "temperatureAsOf": NOW.isoformat(),
    }
    side = served_side([row], NOW)["happo-one"]
    assert [side[f].value for f in ("reportedDepth", "newSnow", "lifts")] == [None] * 3
    reported = row | {"newSnowCm": 20.0, "newSnowSource": RESORT_REPORT}
    assert served_side([reported], NOW)["happo-one"]["newSnow"].value == "20"


def restamped_page(resort_id: str, fixture: str, stamp: str) -> dict[str, Seen]:
    recorded = Path(__file__).parents[1] / "fixtures/hakubavalley" / fixture
    html = re.sub(r"\d{4}/\d{2}/\d{2} \d{2}:\d{2}", f"2026/12/27 {stamp}", recorded.read_text())
    src = next(s for s in HAKUBA_SOURCES if s.resort_id == resort_id)
    with respx.mock() as mock, httpx.Client() as client:
        mock.get(DETAIL_URL.format(slug=src.hakubavalley_slug)).respond(text=html)
        return page_side(src, client, NOW)


# The page is read by the cutoffs production uses. Else every early check would call yesterday's
# restamped figures a mismatch.
@pytest.mark.parametrize(("stamp", "lifts_count"), [("07:08", False), ("08:08", True)])
def test_the_pages_lifts_count_from_productions_cutoff(stamp: str, lifts_count: bool):
    side = restamped_page("tsugaike", "2026-12-22-lifts_tsugaike.html", stamp)
    assert (side["lifts"].value is not None) == lifts_count


@pytest.mark.parametrize(
    ("resort_id", "stamp", "snowfall_counts"),
    [
        ("cortina", "07:08", False),
        ("cortina", "09:08", True),
        ("goryu", "09:08", False),
        ("goryu", "10:08", True),
    ],
)
def test_the_pages_snowfall_counts_from_that_resorts_cutoff(
    resort_id: str, stamp: str, snowfall_counts: bool
):
    side = restamped_page(resort_id, f"2026-12-26_{resort_id}.html", stamp)
    assert (side["newSnow"].value is not None) == snowfall_counts

import re
from pathlib import Path
from typing import Any

import pytest

from hakuba_api.common import Coord
from hakuba_api.japan.catalog import resorts_by_id
from hakuba_api.japan.refresh import (
    CLOSED,
    PREFECTURE_FIXES,
    WEBSITE_FIXES,
    build,
    keep_flags,
    km_to,
    match_spots,
    names_of,
    slug,
)
from hakuba_api.japan.snow import SpotRow
from hakuba_api.skiruns.refresh import OPENSKIMAP_NAMES

SQUARE = [[(138.0, 36.0), (138.1, 36.0), (138.1, 36.1), (138.0, 36.1), (138.0, 36.0)]]


@pytest.mark.parametrize(
    ("raw", "en", "ja"),
    [
        ("ニセコユナイテッド, Niseko United", "Niseko United", "ニセコユナイテッド"),
        ("Sahoro (サホロ)", "Sahoro", "サホロ"),
        (
            "ナスパスキーガーデン, Nasupa sukī gāden, NASPA Ski Garden",
            "NASPA Ski Garden",
            "ナスパスキーガーデン",
        ),
        ("八千穂高原, Yachiho Kōgen", "Yachiho Kogen", "八千穂高原"),
        ("Ohana Resort", "Ohana Resort", "Ohana Resort"),
        ("謎の山", "謎の山", "謎の山"),
        ("Geto Kogen", "Geto Kogen", "夏油高原スキー場"),
    ],
)
def test_names(raw: str, en: str, ja: str) -> None:
    got = names_of(raw)
    assert (got.en, got.ja) == (en, ja)


def test_slug() -> None:
    assert slug("Fu's snow & ice Kōgen") == "fus-snow-and-ice-kogen"
    assert slug("謎の山") == ""


def test_distance_to_an_area() -> None:
    assert km_to(SQUARE, Coord(lat=36.05, lng=138.05)) == 0
    assert km_to(SQUARE, Coord(lat=36.05, lng=138.2)) == pytest.approx(9.0, abs=0.1)
    assert km_to([[(138.0, 36.0)]], Coord(lat=36.01, lng=138.0)) == pytest.approx(1.11, abs=0.01)


def spot(spot_id: str, lat: float, lng: float) -> SpotRow:
    return SpotRow(spot_id, Coord(lat=lat, lng=lng), "open", 100)


def test_a_spot_goes_to_the_nearest_area_or_to_nobody() -> None:
    areas = {"a": SQUARE, "b": [[(138.12, 36.05)]]}
    mine, lost = match_spots(
        areas, [spot("1", 36.05, 138.09), spot("2", 36.05, 138.115), spot("3", 40, 140)]
    )
    assert mine == {"a": ["1"], "b": ["2"]}
    assert len(lost) == 1 and lost[0].startswith("3 (")


def area(area_id: str, name: str, at: tuple[float, float], **props: Any) -> dict[str, Any]:
    return {
        "geometry": {"type": "Point", "coordinates": list(at)},
        "properties": {
            "id": area_id,
            "name": name,
            "status": "operating",
            "activities": ["downhill"],
            "places": [{"iso3166_1Alpha2": "JP", "iso3166_2": "JP-02"}],
            "websites": [],
            **props,
        },
    }


def lift(lift_id: str, of: dict[str, Any]) -> dict[str, Any]:
    return {
        "geometry": {"type": "LineString", "coordinates": [[141, 40.5, 300], [141.01, 40.5, 500]]},
        "properties": {
            "id": lift_id,
            "name": None,
            "status": "operating",
            "liftType": "chair_lift",
            "duration": None,
            "skiAreas": [of],
        },
    }


HAKUBA = [area(f"h{i}", name, (137.8, 36.7)) for i, name in enumerate(OPENSKIMAP_NAMES)]


def test_what_gets_in_and_what_it_says() -> None:
    twin_a, twin_b = area("aaaaaaaaaa", "Moya", (141, 40.5)), area("bbbbbbbbbb", "Moya", (140, 41))
    areas = [
        *HAKUBA,
        twin_a,
        twin_b,
        area("pin", "Only A Pin", (141.5, 41.2)),
        area("shut", "Shut", (142, 40), status="abandoned"),
        area("nordic", "Nordic", (142, 41), activities=["nordic"]),
    ]
    resorts, lines, lost = build(
        iter(areas),
        iter([]),
        iter([lift("l1", twin_a), lift("l2", HAKUBA[0])]),
        [spot("9", 41, 140), spot("8", 36.7, 137.8)],
        known={"bbbbbbbbbb": "moya-old-link"},
    )

    assert [(r.id, [s.id for s in r.spots]) for r in resorts] == [
        ("moya", []),
        ("moya-old-link", ["9"]),
    ]
    assert lost == []
    moya, listed = resorts
    assert (moya.coord.lat, moya.coord.lng) == (40.5, 141)
    assert (moya.base_elevation_m, moya.top_elevation_m, moya.lifts) == (
        300,
        500,
        {"chair_lift": 1},
    )
    assert re.search("lower lift terminal", moya.coord_source)
    # nothing is mapped there, so nothing is said about it
    assert (listed.base_elevation_m, listed.bounds, listed.lifts, listed.runs) == (
        None,
        None,
        {},
        0,
    )
    assert [f.properties.resort_id for f in lines["JP-02"].features] == ["moya"]


def test_two_hills_with_one_name_get_two_ids() -> None:
    a, b = area("aaaaaaaaaa", "Moya", (141, 40.5)), area("bbbbbbbbbb", "Moya", (140, 41))
    resorts, _, _ = build(
        iter([*HAKUBA, a, b]), iter([]), iter([lift("1", a), lift("2", b)]), [], known={}
    )
    assert [r.id for r in resorts] == ["moya", "moya-bbbbbb"]


def test_a_renamed_hakuba_area_stops_the_refresh() -> None:
    with pytest.raises(ValueError, match="9 of the ten"):
        build(iter(HAKUBA[1:]), iter([]), iter([]), [], known={})


def test_a_refresh_keeps_the_flags(tmp_path: Path) -> None:
    old = resorts_by_id()["sayama-ski-area"]
    assert old.flags == ["no_terrain"]
    catalogue = tmp_path / "japan_resorts.json"
    catalogue.write_text(f"[{old.model_dump_json(by_alias=True)}]", encoding="utf-8")
    fresh = [old.model_copy(update={"flags": []}), resorts_by_id()["nozawa-onsen"].model_copy()]
    keep_flags(fresh, catalogue)
    assert [r.flags for r in fresh] == [["no_terrain"], []]


def test_a_dead_website_is_replaced_or_left_out() -> None:
    gone = ["http://gone.example/"]
    moved, lost = (
        "a979ef78bba30eaf069af736536a7717dac2863c",
        "ede194a9fb04358d5589f87c9f34e5a0c6a2852b",
    )
    areas = [
        area(i, n, (140.6, 39.2), websites=gone) for i, n in ((moved, "A"), (lost, "B"), ("c", "C"))
    ]
    resorts, _, _ = build(
        iter([*HAKUBA, *areas]),
        iter([]),
        iter([lift(a["properties"]["name"], a) for a in areas]),
        [],
        known={},
    )
    assert {r.id: r.website for r in resorts} == {
        "a": "https://tengamori.com/ski/",
        "b": None,
        "c": "http://gone.example/",
    }


def test_the_committed_data_has_the_website_fixes() -> None:
    got = {r.openskimap_id: r.website for r in resorts_by_id().values()}
    assert {i: got[i] for i in WEBSITE_FIXES} == WEBSITE_FIXES


def test_a_resort_on_a_border_is_in_the_prefecture_of_its_address() -> None:
    kuriko = "b8707ce6012e2f74b0b83a08604fe24a17e6c842"
    places = [
        {"iso3166_1Alpha2": "JP", "iso3166_2": "JP-07"},
        {"iso3166_1Alpha2": "JP", "iso3166_2": "JP-06"},
    ]
    there = area(kuriko, "Kuriko", (140.3, 37.9), places=places)
    resorts, lines, _ = build(
        iter([*HAKUBA, there]), iter([]), iter([lift("l1", there)]), [], known={}
    )
    assert [r.prefecture.code for r in resorts] == ["JP-06"]
    assert list(lines) == ["JP-06"]


def test_the_committed_data_has_the_prefecture_fixes() -> None:
    got = {r.openskimap_id: r.prefecture.code for r in resorts_by_id().values()}
    assert {i: got[i] for i in PREFECTURE_FIXES} == PREFECTURE_FIXES


def test_a_resort_closed_for_good_is_left_out_with_its_lines() -> None:
    shut, open_ = area(next(iter(CLOSED)), "Shut", (131.1, 32.6)), area("o", "Open", (131.2, 32.6))
    resorts, lines, _ = build(
        iter([*HAKUBA, shut, open_]),
        iter([]),
        iter([lift("l1", shut), lift("l2", open_)]),
        [],
        known={},
    )
    assert [r.id for r in resorts] == ["open"]
    assert [f.properties.id for ls in lines.values() for f in ls.features] == ["l2"]
    assert not CLOSED.keys() & {r.openskimap_id for r in resorts_by_id().values()}

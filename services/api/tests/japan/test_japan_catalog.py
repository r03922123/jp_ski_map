"""The nationwide catalogue as committed (SPEC-japan-resorts)."""

from fastapi.testclient import TestClient

from hakuba_api.catalog import load_resorts
from hakuba_api.common import Coord, km
from hakuba_api.japan.catalog import load_japan_lines, load_japan_resorts, resorts_by_id
from hakuba_api.main import app
from hakuba_api.validate import validate_japan

api = TestClient(app)


def test_the_committed_data_is_valid() -> None:
    resorts = load_japan_resorts()
    codes = {r.prefecture.code for r in resorts}
    assert validate_japan(resorts, {c: load_japan_lines(c) for c in codes}) == []


def test_the_resorts_people_ask_for_are_there_and_report() -> None:
    for resort_id in (
        "niseko-united", "rusutsu-resort-ski-area", "furano-ski-resort", "kiroro-resort",
        "appi-kogen-ski-resort", "zao-onsen-ski-resort", "naeba-ski-resort", "nozawa-onsen",
        "gala-yuzawa-snow-resort", "madarao-kogen-mountain-resort",
    ):  # fmt: skip
        r = resorts_by_id()[resort_id]
        assert r.spots and r.runs and r.lifts and r.website, resort_id


def test_hakubas_ten_are_not_listed_again() -> None:
    bases = [a.coord for r in load_resorts() for a in r.access_points]
    near = [r.id for r in load_japan_resorts() if any(km(r.coord, b) < 1 for b in bases)]
    assert near == []


def test_validation_names_what_is_wrong() -> None:
    good = resorts_by_id()["nozawa-onsen"]
    bad = good.model_copy(update={"coord": Coord(lat=48.8, lng=2.3), "runs": 1})
    errors = validate_japan([good, bad], {"JP-20": load_japan_lines("JP-20")})
    assert "japan: duplicate id nozawa-onsen" in errors
    assert "japan: nozawa-onsen is outside Japan" in errors
    assert "japan: nozawa-onsen counts other runs or lifts than its lines hold" in errors


def test_endpoints() -> None:
    listed = api.get("/api/japan/resorts")
    assert listed.headers["cache-control"] == "public, max-age=3600"
    niseko = next(r for r in listed.json() if r["id"] == "niseko-united")
    assert niseko["prefecture"]["code"] == "JP-01"
    assert len(niseko["spots"]) == 4

    lines = api.get("/api/japan/ski-lines/JP-01").json()["features"]
    mine = [f for f in lines if f["properties"]["resortId"] == "niseko-united"]
    assert len(mine) == niseko["runs"] + sum(niseko["lifts"].values())


def test_a_prefecture_without_a_resort_is_404() -> None:
    assert api.get("/api/japan/ski-lines/JP-47").status_code == 404
    assert api.get("/api/japan/ski-lines/..%2Fresorts").status_code == 404


def test_every_prefectures_answer_fits_vercels_limit() -> None:
    for code in {r.prefecture.code for r in load_japan_resorts()}:
        assert len(api.get(f"/api/japan/ski-lines/{code}").content) < 4_000_000, code

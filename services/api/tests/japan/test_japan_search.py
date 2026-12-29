from typing import Any

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.main import app
from hakuba_api.places import photon
from hakuba_api.places.photon import PHOTON_REVERSE_URL, PHOTON_URL
from hakuba_api.places.suggest import clear_cache

api = TestClient(app)


@pytest.fixture(autouse=True)
def no_photon(monkeypatch: pytest.MonkeyPatch) -> Any:
    clear_cache()
    photon.clear_cache()
    monkeypatch.delenv("HAKUBA_SEMANTIC_URL", raising=False)
    with respx.mock(assert_all_called=False) as mock:
        mock.route(host="localhost").respond(503)  # no routing engine: straight lines
        mock.get(PHOTON_REVERSE_URL).respond(json={"features": []})
        yield mock.get(PHOTON_URL).respond(json={"features": []})


def ids(q: str, **params: Any) -> list[str]:
    got = api.get("/api/places/suggest", params={"q": q, "japan": True, **params})
    assert got.status_code == 200, got.text
    return [s["id"] for s in got.json()]


@pytest.mark.parametrize(
    ("q", "first"),
    [
        ("niseko", "jp:niseko-united"),
        ("ニセコ", "jp:niseko-united"),
        ("Hirafu", "jp:niseko-united"),
        ("nozawa", "jp:nozawa-onsen"),
        ("野沢温泉", "jp:nozawa-onsen"),
        ("naeba", "jp:naeba-ski-resort"),
        ("rusutsu", "jp:rusutsu-resort-ski-area"),
        ("kiroro", "jp:kiroro-resort"),
        ("gala", "jp:gala-yuzawa-snow-resort"),
        ("lotte arai", "jp:arai-snow-resort"),
        ("アルツ磐梯", "jp:hoshino-resorts-nekoma-mountain"),
        ("happo", "happo-one"),
        ("hakuba", "hakuba47"),
        ("八方", "happo-one"),
        ("cortina", "cortina"),
        ("norikura", "norikura"),
        ("gor", "goryu"),
        ("niseko hirafu", "jp:niseko-united"),
    ],
)
def test_first_row(q: str, first: str) -> None:
    got = ids(q)
    if first == "hakuba47":
        assert got and not got[0].startswith("jp:")
    else:
        assert got[0] == first


def test_without_the_flag_nothing_changes() -> None:
    assert api.get("/api/places/suggest", params={"q": "niseko"}).json() == []


def test_a_known_name_does_not_wait_for_photon(no_photon: respx.Route) -> None:
    ids("kiroro")
    assert no_photon.call_count == 0


def test_a_resort_is_an_answer_while_photon_is_down(no_photon: respx.Route) -> None:
    no_photon.mock(side_effect=httpx.ReadTimeout("slow"))
    assert "jp:kiroro-resort" in ids("kirorro")  # a typo: Photon is still asked


@pytest.mark.parametrize("q", ["niseko hotel", "hotel", "coffee near happo"])
def test_no_resort_for_lodging_or_a_kind_of_place(q: str) -> None:
    assert not [i for i in ids(q) if i.startswith("jp:")]


def test_the_resorts_chip_goes_by_where_the_map_looks() -> None:
    away = api.get(
        "/api/places/suggest",
        params={"category": "resorts", "near": "42.86,140.70", "japan": True},
    ).json()
    assert away[0]["id"] == "jp:niseko-united"
    assert away[0]["distanceKind"] == "straight-line"
    here = ids("", category="resorts", near="36.70,137.86")
    assert not [i for i in here if i.startswith("jp:")]


def test_a_link_finds_its_resort_again() -> None:
    got = api.get("/api/places/resolve", params={"id": "jp:nozawa-onsen"}).json()
    assert (got["name"], got["kind"]) == ("Nozawa Onsen", "resort")
    assert got["detail"] == "Ski resort · Nagano"
    assert api.get("/api/places/resolve", params={"id": "jp:nowhere"}).status_code == 404
    assert api.get("/api/places/resolve", params={"id": "nozawa-onsen"}).status_code == 404

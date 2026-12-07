import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.common.geo import Coord
from hakuba_api.main import app
from hakuba_api.places import address, photon, suggest
from hakuba_api.places.address import (
    GSI_URL,
    match_lodging_by_address,
    parse_hakuba_address,
)
from hakuba_api.places.models import Place
from hakuba_api.places.photon import PHOTON_URL


@pytest.fixture
def api() -> Iterator[TestClient]:
    address.clear_cache()
    photon.clear_cache()
    suggest.clear_cache()
    yield TestClient(app)


@pytest.fixture
def mock() -> Iterator[respx.MockRouter]:
    with respx.mock(assert_all_called=False) as m:
        yield m


@pytest.mark.parametrize(
    ("raw", "municipality", "district", "lot"),
    [
        ("長野県北安曇郡白馬村北城5221", "白馬村", "北城", "5221"),
        ("〒399-9301 長野県北安曇郡白馬村北城3020-868", "白馬村", "北城", "3020-868"),
        ("白馬村大字北城１２８４０−１", "白馬村", "北城", "12840-1"),
        (
            "5221 Hokujo, Hakuba, Kitaazumi District, Nagano 399-9301, Japan",
            "白馬村",
            "北城",
            "5221",
        ),
        ("3020-868 Hokujo, Hakuba, Nagano", "白馬村", "北城", "3020-868"),
        ("22201-55 Kamishiro, Hakuba", "白馬村", "神城", "22201-55"),
        ("12860-1 Chikuniotsu, Otari, Nagano", "小谷村", "千国乙", "12860-1"),
        ("20490-4 Taira, Omachi, Nagano", "大町市", "平", "20490-4"),
    ],
)
def test_parse_hakuba_address(raw: str, municipality: str, district: str, lot: str) -> None:
    parsed = parse_hakuba_address(raw)
    assert parsed is not None
    assert parsed.municipality == municipality
    assert parsed.district == district
    assert lot in parsed.lots


@pytest.mark.parametrize(
    "query",
    [
        "Hotel 24sweets Hakuba",
        "Courtyard by Marriott Hakuba",
        "Hakuba Tokyu Hotel",
        "白馬村北城",
        "123 Main St, Tokyo",
        "Happo bus terminal",
    ],
)
def test_non_address_queries_return_none(query: str) -> None:
    assert parse_hakuba_address(query) is None


def test_match_lodging_by_address_prefers_matching_district() -> None:
    near = Coord(lat=36.70, lng=137.845)
    lodgings = [
        Place(
            id="ov:1",
            name="Kamishiro Inn",
            kind="hotel",
            coord=Coord(lat=36.66, lng=137.84),
            address="神城5221",
            source="overture-snapshot",
        ),
        Place(
            id="ov:2",
            name="雪の荘",
            name_ja="雪の荘",
            kind="hotel",
            coord=Coord(lat=36.7005, lng=137.8436),
            address="北城八方5221",
            source="overture-snapshot",
        ),
    ]
    parsed = parse_hakuba_address("5221 Hokujo, Hakuba, Nagano 399-9301")
    assert parsed is not None
    hits = match_lodging_by_address(parsed, lodgings, near, limit=5)
    assert [h.name for h in hits] == ["雪の荘"]


def test_suggest_finds_local_lodging_by_japanese_or_english_address(
    api: TestClient, mock: respx.MockRouter
) -> None:
    gsi_call = mock.get(GSI_URL).respond(json=[])
    photon_call = mock.get(PHOTON_URL).respond(json={"features": []})

    for q in ("長野県北安曇郡白馬村北城5221", "5221 Hokujo, Hakuba, Nagano 399-9301"):
        body: Any = api.get("/api/places/suggest", params={"q": q, "near": "36.70,137.845"}).json()
        assert body[0]["name"] == "雪の荘"
        assert body[0]["kind"] == "lodging"

    assert gsi_call.call_count == 0
    assert photon_call.call_count == 0


def test_suggest_falls_back_to_gsi_when_no_local_lodging_has_address(
    api: TestClient, mock: respx.MockRouter
) -> None:
    gsi_call = mock.get(GSI_URL).respond(
        json=[
            {
                "geometry": {"coordinates": [137.839508, 36.693382], "type": "Point"},
                "type": "Feature",
                "properties": {"addressCode": "", "title": "長野県白馬村北城３０２０番地"},
            }
        ]
    )
    mock.get(PHOTON_URL).respond(json={"features": []})

    body: Any = api.get(
        "/api/places/suggest",
        params={"q": "〒399-9301 長野県北安曇郡白馬村北城3020-868", "near": "36.70,137.845"},
    ).json()

    assert gsi_call.call_count == 1
    assert gsi_call.calls.last.request.url.params["q"] == "長野県北安曇郡白馬村北城3020-868"
    assert len(body) == 1
    assert body[0]["name"] == "長野県白馬村北城３０２０番地"
    assert body[0]["source"] == "gsi"
    assert body[0]["kind"] == "place"
    assert body[0]["detail"] == "Address"


def test_suggest_converts_english_address_for_gsi(api: TestClient, mock: respx.MockRouter) -> None:
    gsi_call = mock.get(GSI_URL).respond(
        json=[
            {
                "geometry": {"coordinates": [137.839508, 36.693382], "type": "Point"},
                "type": "Feature",
                "properties": {"addressCode": "", "title": "長野県白馬村北城３０２０番地"},
            }
        ]
    )

    body: Any = api.get(
        "/api/places/suggest",
        params={"q": "3020-868 Hokujo, Hakuba, Nagano", "near": "36.70,137.845"},
    ).json()

    assert gsi_call.calls.last.request.url.params["q"] == "白馬村北城3020-868"
    assert body[0]["source"] == "gsi"


def test_suggest_drops_out_of_hakuba_gsi_hits_and_survives_gsi_error(
    api: TestClient, mock: respx.MockRouter
) -> None:
    mock.get(GSI_URL).respond(
        json=[
            {
                "geometry": {"coordinates": [139.767, 35.681], "type": "Point"},
                "type": "Feature",
                "properties": {"addressCode": "", "title": "東京都千代田区"},
            }
        ]
    )
    mock.get(PHOTON_URL).respond(json={"features": []})

    body: Any = api.get(
        "/api/places/suggest",
        params={"q": "白馬村北城99999", "near": "36.70,137.845"},
    ).json()
    assert body == []

    address.clear_cache()
    mock.get(GSI_URL).mock(side_effect=httpx.ReadTimeout("slow"))
    body = api.get(
        "/api/places/suggest",
        params={"q": "白馬村北城99999", "near": "36.70,137.845"},
    ).json()
    assert body == []


def test_address_eval_100_cases(
    api: TestClient, mock: respx.MockRouter, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Industry-sized 100-case address eval (45% JA, 35% EN, 20% TC/SC/Mixed; 50/30/20 split)."""

    def _no_limit(_source: str) -> None:
        pass

    monkeypatch.setattr(address, "spend_upstream", _no_limit)
    cases: list[dict[str, Any]] = json.loads(
        (Path(__file__).parent / "address_eval.json").read_text()
    )
    assert len(cases) == 100

    mock.get(PHOTON_URL).respond(json={"features": []})
    mock.get(GSI_URL).respond(
        json=[
            {
                "geometry": {"coordinates": [137.8395, 36.6934], "type": "Point"},
                "type": "Feature",
                "properties": {"addressCode": "", "title": "長野県白馬村北城"},
            }
        ]
    )

    for case in cases:
        q = case["query"]
        mode = case["mode"]
        if mode == "local":
            body: Any = api.get(
                "/api/places/suggest", params={"q": q, "near": "36.70,137.845"}
            ).json()
            assert body, f"expected local hit for {q!r}"
            assert body[0]["name"] == case["expected_name"], f"wrong hit for {q!r}: {body[0]}"
            assert body[0]["kind"] in ("lodging", "place")
            assert body[0]["source"] in ("osm-snapshot", "overture-snapshot")
        elif mode == "gsi":
            parsed = parse_hakuba_address(q)
            assert parsed is not None, f"failed to parse GSI case {q!r}"
            canonical = "".join(
                p for p in (parsed.municipality, parsed.district, parsed.lots[0]) if p
            )
            assert canonical == case["expected_canonical"], f"bad canonical for {q!r}: {canonical}"
            body = api.get("/api/places/suggest", params={"q": q, "near": "36.70,137.845"}).json()
            assert body and body[0]["source"] == "gsi", f"expected GSI hit for {q!r}"
        else:
            assert mode == "abstain"
            # Resort names with numbers (like "Hakuba 47") are handled by local name rank,
            # while non-address queries must never parse as an address.
            if q != "Hakuba 47":
                assert parse_hakuba_address(q) is None, f"false address parse for {q!r}"
            body = api.get("/api/places/suggest", params={"q": q, "near": "36.70,137.845"}).json()
            assert all(b["source"] != "gsi" for b in body), f"GSI triggered for {q!r}"

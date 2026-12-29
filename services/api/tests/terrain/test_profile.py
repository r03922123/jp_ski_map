"""Elevation profiles from Terrarium tiles. The tiles are the real ones over Happo."""

import struct
import zlib
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.japan.catalog import load_japan_lines, resorts_by_id
from hakuba_api.main import app
from hakuba_api.terrain import profile
from hakuba_api.terrain.dem import SIZE, TILE_URL, ZOOM, decode_terrarium, sample, tiles_for
from hakuba_api.terrain.profile import STATED_SOURCE, TERRAIN_SOURCE, clear_tiles

TILES = Path(__file__).parents[1] / "fixtures" / "terrain"
GRAT_QUAD_TOP = (36.69697, 137.79927)


@pytest.fixture(autouse=True)
def fresh_tiles() -> Iterator[None]:
    clear_tiles()
    yield
    clear_tiles()


def png(rows: list[tuple[int, bytes]], colour: int = 2, size: int = SIZE) -> bytes:
    """A PNG from (filter, already filtered bytes) rows."""

    def chunk(kind: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
        )

    raw = b"".join(bytes([f]) + row for f, row in rows)
    header = struct.pack(">IIBBBBB", size, size, 8, colour, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


def flat(metres: int) -> bytes:
    v = metres + 32768
    return png([(0, bytes([v >> 8, v & 0xFF, 0]) * SIZE)] * SIZE)


def test_every_png_filter_gives_back_the_same_heights() -> None:
    """Rows of one slope written with each of PNG's five filters decode to that slope."""
    want = [[(y * 7 + x * 3) % 256 for x in range(SIZE)] for y in range(SIZE)]
    plain = [bytes(b for v in row for b in (134, v, 128)) for row in want]
    rows: list[tuple[int, bytes]] = []
    for y, row in enumerate(plain):
        up = plain[y - 1] if y else bytes(len(row))
        kind, out = y % 5, bytearray()
        for i, value in enumerate(row):
            a = row[i - 3] if i >= 3 else 0
            b, c = up[i], up[i - 3] if i >= 3 else 0
            p = a + b - c
            paeth = min((a, b, c), key=lambda n: abs(p - n))
            out.append((value - (0, a, b, (a + b) // 2, paeth)[kind]) & 0xFF)
        rows.append((kind, bytes(out)))
    got = decode_terrarium(png(rows))
    for y in range(SIZE):
        for x in range(0, SIZE, 17):
            assert got.at(x, y) == 134 * 256 + want[y][x] + 0.5 - 32768


@pytest.mark.parametrize(
    "bad",
    [
        b"",
        b"<Error>NoSuchKey</Error>",
        flat(100)[:-200],
        png([(9, bytes(SIZE * 3))] * SIZE),
        png([(0, bytes(128 * 3))] * 128, size=128),
        png([(0, bytes(SIZE))] * SIZE, colour=0),
    ],
)
def test_anything_but_a_whole_terrarium_tile_is_refused(bad: bytes) -> None:
    with pytest.raises(ValueError):
        decode_terrarium(bad)


def test_the_real_tile_puts_the_top_of_happo_near_its_stated_height() -> None:
    tiles = {
        t: decode_terrarium((TILES / f"{ZOOM}-{t[0]}-{t[1]}.png").read_bytes())
        for t in tiles_for([GRAT_QUAD_TOP])
    }
    assert sample(tiles, *GRAT_QUAD_TOP) == pytest.approx(1831, abs=15)  # pyright: ignore[reportUnknownMemberType]


def serve_real_happo(request: httpx.Request) -> httpx.Response:
    x, y = request.url.path.removesuffix(".png").split("/")[-2:]
    recorded = TILES / f"{ZOOM}-{x}-{y}.png"
    return httpx.Response(200, content=recorded.read_bytes() if recorded.exists() else flat(900))


def test_happos_profile_climbs_from_its_base_to_the_grat_quad() -> None:
    with respx.mock() as mock:
        route = mock.get(url__startswith=TILE_URL.split("{")[0]).mock(side_effect=serve_real_happo)
        api = TestClient(app)
        first = api.get("/api/elevation-profiles")
        fetched = route.call_count
        assert api.get("/api/elevation-profiles").json() == first.json()
        assert route.call_count == fetched  # the ground doesn't change: read once
    assert len(first.json()) == 10
    assert "s-maxage=86400" in first.headers["cache-control"]
    happo = next(p for p in first.json() if p["resortId"] == "happo-one")
    assert (happo["shape"], happo["source"]) == ("terrain", TERRAIN_SOURCE)
    assert [len(x) for x in (happo["points"], *happo["ridges"])] == [61, 61, 61]
    start, end = happo["points"][0], happo["points"][-1]
    assert start["distanceM"] == 0 and 3300 < end["distanceM"] < 3500
    assert abs(start["elevationM"] - 779) <= 10 and abs(end["elevationM"] - 1828) <= 10
    assert max(p["elevationM"] for p in happo["points"]) <= 1840
    assert happo["lifts"][0]["liftType"] == "gondola"


def test_without_tiles_it_is_a_straight_line_between_the_stated_heights() -> None:
    with respx.mock() as mock:
        mock.get(url__startswith=TILE_URL.split("{")[0]).respond(503)
        r = TestClient(app).get("/api/elevation-profiles")
    happo = next(p for p in r.json() if p["resortId"] == "happo-one")
    assert (happo["shape"], happo["source"]) == ("straight", STATED_SOURCE)
    assert [p["elevationM"] for p in happo["points"]] == [760, 1831]
    assert happo["ridges"] == []
    assert "s-maxage=60" in r.headers["cache-control"]


def test_a_hanging_tile_host_is_waited_for_once_not_once_a_resort() -> None:
    asked: list[str] = []

    def hang(request: httpx.Request) -> httpx.Response:
        asked.append(request.url.path)
        raise httpx.ReadTimeout("hangs")

    with respx.mock() as mock:
        route = mock.get(url__startswith=TILE_URL.split("{")[0]).mock(side_effect=hang)
        api = TestClient(app)
        first = api.get("/api/elevation-profiles").json()
        assert {p["shape"] for p in first} == {"straight"}
        assert len(asked) == len(set(asked))  # all at once, and no tile a second time
        api.get("/api/elevation-profiles")
        assert route.call_count == len(set(asked))  # nor by the next request, for a minute


def test_one_bad_tile_costs_only_the_resorts_on_it() -> None:
    def all_but_one(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404) if "/3616/" in request.url.path else serve_real_happo(request)

    with respx.mock() as mock:
        mock.get(url__startswith=TILE_URL.split("{")[0]).mock(side_effect=all_but_one)
        shapes = {p["shape"] for p in TestClient(app).get("/api/elevation-profiles").json()}
    assert shapes == {"straight", "terrain"}


def test_tsugaikes_sightseeing_ropeway_is_not_its_summit() -> None:
    with respx.mock() as mock:
        mock.get(url__startswith=TILE_URL.split("{")[0]).respond(503)
        r = TestClient(app).get("/api/elevation-profiles")
    tsugaike = next(p for p in r.json() if p["resortId"] == "tsugaike")
    assert "cable_car" not in {lift["liftType"] for lift in tsugaike["lifts"]}
    assert max(lift["topElevationM"] for lift in tsugaike["lifts"]) < 1720


def japan_profile(resort_id: str, metres: Callable[[int, int], int] | None) -> Any:
    def tile(request: httpx.Request) -> httpx.Response:
        x, y = map(int, request.url.path.removesuffix(".png").split("/")[-2:])
        return httpx.Response(200, content=flat(metres(x, y))) if metres else httpx.Response(503)

    with respx.mock() as mock:
        mock.get(url__startswith=TILE_URL.split("{")[0]).mock(side_effect=tile)
        return TestClient(app).get(f"/api/japan/resorts/{resort_id}/profile")


def test_a_resort_elsewhere_has_a_profile_from_its_lowest_lift_to_its_highest() -> None:
    r = japan_profile("nozawa-onsen", lambda x, y: x - y)
    body = r.json()
    assert (body["resortId"], body["shape"], body["source"]) == (
        "nozawa-onsen",
        "terrain",
        TERRAIN_SOURCE,
    )
    assert [len(x) for x in (body["points"], *body["ridges"])] == [61, 61, 61]
    assert 1000 < body["points"][-1]["distanceM"] < 8000
    assert body["lifts"]
    assert "s-maxage=86400" in r.headers["cache-control"]


def test_without_tiles_a_resort_elsewhere_is_drawn_between_its_mapped_heights() -> None:
    r = japan_profile("nozawa-onsen", None)
    resorts = TestClient(app).get("/api/japan/resorts").json()
    nozawa = next(x for x in resorts if x["id"] == "nozawa-onsen")
    assert r.json()["shape"] == "straight"
    assert [p["elevationM"] for p in r.json()["points"]] == [
        nozawa["baseElevationM"],
        nozawa["topElevationM"],
    ]
    assert "s-maxage=60" in r.headers["cache-control"]


def test_a_resort_without_a_mapped_lift_has_no_profile() -> None:
    resorts = TestClient(app).get("/api/japan/resorts").json()
    bare = next(x for x in resorts if not x["lifts"])
    r = TestClient(app).get(f"/api/japan/resorts/{bare['id']}/profile")
    assert (r.status_code, r.json()) == (200, None)
    assert TestClient(app).get("/api/japan/resorts/happo-one/profile").status_code == 404


@pytest.mark.parametrize(
    ("resort_id", "counts"),
    [
        ("asahidake", True),  # its only lift: the runs start at its top and end at its foot
        ("hakkoda-ropeway", True),  # its run ends 13 m above the ropeway's foot
        ("pilatus-tateshina-snow-resort", True),
        ("biwako-valley", False),  # brings you up to the resort: no run goes down to its foot
        ("senjojiki", False),  # no run is mapped
    ],
)
def test_a_ropeway_is_a_ski_lift_where_runs_reach_both_its_ends(
    resort_id: str, counts: bool
) -> None:
    lines = load_japan_lines(resorts_by_id()[resort_id].prefecture.code)
    kinds = {f.properties.lift_type for f in profile.ski_lifts(resort_id, lines)}
    assert ("cable_car" in kinds) is counts


def test_only_so_many_tiles_are_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(profile, "MOST_TILES", 1)
    assert japan_profile("nozawa-onsen", lambda _x, _y: 500).status_code == 200
    kept = profile._tiles  # pyright: ignore[reportPrivateUsage]
    first = set(kept)
    assert first
    assert japan_profile("niseko-united", lambda _x, _y: 500).status_code == 200
    assert kept and not first & set(kept)


def test_a_lift_whose_ends_read_the_same_height_still_has_a_line(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    lifts = profile.ski_lifts("happo-one", profile.load_ski_lines())[:1]

    def level(_tiles: Any, _lat: float, _lng: float) -> float:
        return 500.0

    monkeypatch.setattr(profile, "sample", level)
    with respx.mock:
        respx.get(url__startswith=TILE_URL.split("{")[0]).respond(content=flat(500))
        found = profile.profile_of("x", lifts, profile.Stated(None, None, "x"))
    assert found and found.points[-1].distance_m > 0


def test_tiles_kept_while_a_neighbour_fails_stay_within_the_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fetch(tile: Any, _client: httpx.Client) -> Any:
        if tile == max(wanted):
            raise profile.UpstreamError("terrain-tiles", "down")
        return decode_terrarium(flat(500))

    points = [profile.Coord(lat=36.0 + i / 5, lng=137.8) for i in range(6)]
    wanted = tiles_for([(p.lat, p.lng) for p in points])
    monkeypatch.setattr(profile, "fetch_tile", fetch)
    monkeypatch.setattr(profile, "MOST_TILES", 2)
    with pytest.raises(profile.UpstreamError):
        profile._need(points)  # pyright: ignore[reportPrivateUsage]
    assert len(profile._tiles) <= 2  # pyright: ignore[reportPrivateUsage]

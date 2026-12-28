"""The Hakuba block: heights to Terrarium PMTiles, with the shading baked (SPEC-hakuba-table T1)."""

import io
import json
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pytest
from hakuba_api.terrain.dem import decode_terrarium
from PIL import Image

from hakuba_pipeline import terrain as t


def grid(height: Callable[[np.ndarray, np.ndarray], np.ndarray]) -> t.Grid:
    """0.6 degrees around Hakuba at 6 arc seconds, heights from a function of (lat, lng)."""
    n = 360
    lat = 37 - (np.arange(n) + 0.5) / 600
    lng = 137.5 + (np.arange(n) + 0.5) / 600
    lats, lngs = np.meshgrid(lat, lng, indexing="ij")
    return t.Grid(height(lats, lngs).astype(np.float32), 137.5, 37.0, 1 / 600)


SLOPE = grid(lambda lat, lng: 1000 + (lng - 137.8) * 5000 + (lat - 36.7) * 3000)


def test_sampling_reproduces_a_plane():
    lat, lng = np.array([[36.7, 36.65]]), np.array([[137.8, 137.9]])
    assert t.sample(SLOPE, lat, lng) == pytest.approx(np.array([[1000, 1350]]), abs=0.1)


def test_terrarium_survives_the_api_decoder():
    heights = np.linspace(0, 3200, 256 * 256).reshape(256, 256)
    out = io.BytesIO()
    Image.fromarray(t.terrarium(heights, step=0.25)).save(out, "PNG")
    back = np.array(decode_terrarium(out.getvalue()).metres).reshape(256, 256)
    assert np.abs(back - heights).max() <= 0.125


@pytest.mark.parametrize(
    ("zxy", "tile_id"),
    [
        ((0, 0, 0), 0),
        ((1, 0, 0), 1),
        ((1, 0, 1), 2),
        ((1, 1, 1), 3),
        ((1, 1, 0), 4),
        ((2, 0, 0), 5),
    ],
)
def test_tile_ids_follow_the_pmtiles_spec(zxy: tuple[int, int, int], tile_id: int):
    assert t.tile_id(*zxy) == tile_id


def test_pmtiles_round_trip(tmp_path: Path):
    tiles = {(12, 3615, 1600): b"one", (12, 3616, 1600): b"three", (11, 1807, 800): b"zero"}
    path = tmp_path / "x.pmtiles"
    t.write_pmtiles(path, tiles, bounds=(137.7, 36.5, 138, 36.9), metadata={"attribution": "a"})
    raw = path.read_bytes()
    assert raw[:8] == b"PMTiles\x03"
    header, metadata, back = t.read_pmtiles(path)
    assert back == tiles
    assert metadata == {"attribution": "a"}
    assert (header["min_zoom"], header["max_zoom"], header["tile_type"]) == (11, 12, 4)
    assert header["bounds"] == pytest.approx((137.7, 36.5, 138, 36.9))


def test_the_block_is_cut_at_tile_edges_and_flat_outside():
    west, _, east, _ = t.BLOCK.bounds
    # a vertex of every terrain mesh falls on the cut, so the wall is straight
    for lng in (west, east):
        assert ((lng + 180) / 360 * 2**t.CUT_ZOOM) % 1 == pytest.approx(0, abs=1e-6)
    heights = t.cut(t.raster(SLOPE, 12, t.BLOCK.pixels(12, ring=1)), 12)
    box = t.BLOCK.pixels(12, ring=1)
    inside = t.BLOCK.pixels(12)
    assert heights[0, 0] == 0 and heights[-1, -1] == 0
    assert heights[inside.top - box.top, inside.left - box.left] > 0
    assert heights[inside.top - box.top - 1, inside.left - box.left] == 0


def test_all_ten_resorts_stand_on_the_block():
    resorts = json.loads((Path(__file__).parents[2] / "data/resorts.json").read_text())
    west, south, east, north = t.BLOCK.bounds
    for r in resorts:
        for p in r["accessPoints"]:
            assert west < p["coord"]["lng"] < east and south < p["coord"]["lat"] < north, r["id"]


def test_shade_darkens_the_side_away_from_the_light_and_a_valley():
    z = 30.0
    x = np.mgrid[0:120, 0:120][1]
    ridge = 1000 - np.abs(x - 60) * z  # slopes face west and east; the light is north-west
    shade = t.shade(ridge.astype(float), metres=z)
    assert shade[60, 30] > shade[60, 90]
    valley = np.abs(x - 60) * z
    ao = t.openness(valley.astype(float), metres=z)
    assert ao[60, 60] < ao[60, 10]
    assert t.openness(np.zeros((60, 60)), metres=z)[30, 30] == pytest.approx(1)


MAP = Path(__file__).parents[2] / "apps/web/public/map"


def test_the_committed_terrain_is_whole_and_matches_its_fingerprint():
    assert t.compare(MAP, t.FINGERPRINT) == []


@pytest.mark.parametrize("bad", [np.nan, np.inf, -50.5, 3200.5, -32767.0])
def test_a_missing_or_impossible_height_stops_the_build(bad: float):
    heights = np.full((4, 4), 700.0)
    t.check_heights(heights, "ok")
    heights[2, 1] = bad
    with pytest.raises(ValueError, match="1 heights missing or outside"):
        t.check_heights(heights, "x")


def test_a_hole_in_the_source_is_found_before_it_becomes_sea_level(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    holed = t.Grid(SLOPE.heights.copy(), SLOPE.west, SLOPE.north, SLOPE.step)
    holed.heights[180, 180] = -32767  # 36.7 N, 137.8 E
    monkeypatch.setattr(t, "load", lambda _: (holed, {}))  # pyright: ignore[reportUnknownLambdaType, reportUnknownArgumentType]
    with pytest.raises(ValueError, match="source under the block"):
        t.build([], tmp_path)
    assert list(tmp_path.iterdir()) == []


def test_a_lost_tile_or_one_changed_height_is_named(tmp_path: Path):
    dem, shade = "hakuba-dem-v1.pmtiles", "hakuba-shade-v1.pmtiles"
    (tmp_path / shade).write_bytes((MAP / shade).read_bytes())
    header, about, tiles = t.read_pmtiles(MAP / dem)
    zxy = (12, 3615, 1600)
    body = tiles.pop(zxy)
    t.write_pmtiles(tmp_path / dem, tiles, header["bounds"], about)
    with pytest.raises(ValueError, match="tile 12/3615/1600 is missing"):
        t.fingerprint(tmp_path)
    with Image.open(io.BytesIO(body)) as im:
        pixels = np.asarray(im.convert("RGB")).copy()
    pixels[5, 5, 2] ^= 64  # a quarter of a metre
    tiles[zxy] = t.webp(pixels, lossless=True, quality=100)
    t.write_pmtiles(tmp_path / dem, tiles, header["bounds"], about)
    assert t.compare(tmp_path, t.FINGERPRINT) == ["files", "heights"]

"""A block of terrain for every resort in Japan (SPEC-japan-resorts "In 3D")."""

import io
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from hakuba_pipeline import resort_blocks as b
from hakuba_pipeline.terrain import Grid, sample


def resort(lat: float, lng: float, half: float | None = 0.01) -> b.Json:
    bounds = half and {
        "south": lat - half,
        "north": lat + half,
        "west": lng - half,
        "east": lng + half,
    }
    return {"id": "x", "coord": {"lat": lat, "lng": lng}, "bounds": bounds}


def plane(lat: float, lng: float) -> float:
    return 1000 + (lat - 38) * 4000 + (lng - 140) * 3000


@pytest.fixture
def tiles(monkeypatch: pytest.MonkeyPatch) -> list[tuple[int, int]]:
    """Square degrees of one plane, as the source has them: first point on the north-west corner."""
    asked: list[tuple[int, int]] = []

    def tile(_: Path, lat: int, lng: int) -> np.ndarray:
        asked.append((lat, lng))
        n = np.arange(3600) / 3600
        return (plane(lat + 1, lng) - n[:, None] * 4000 + n[None, :] * 3000).astype(np.float32)

    monkeypatch.setattr(b, "_tile", tile)
    return asked


def test_a_block_across_four_square_degrees_has_no_seam(tiles: list[tuple[int, int]]):
    r = resort(38.0, 140.0)
    s = b.square(r, 6000)
    lat, lng, _ = s.points(100)
    heights = sample(b.source(Path(), r), lat, lng)
    assert set(tiles) == b.tiles_of(r) == {(37, 139), (37, 140), (38, 139), (38, 140)}
    assert np.abs(heights - np.vectorize(plane)(lat, lng)).max() < 0.5


def test_a_block_has_hakubas_proportions_and_room_round_the_runs():
    r = resort(43.0, 141.0, 0.02)
    s = b.square(r, b.width_of(r))
    assert s.height / s.width == pytest.approx(17 / 13, rel=0.01)
    assert s.height * b.EARTH_M * np.cos(np.radians(43)) == pytest.approx(
        b.ROOM * 0.04 * b.EARTH_M / 360, rel=0.01
    )
    assert b.width_of(resort(43.0, 141.0, None)) == b.LEAST_M


def test_a_steep_mountain_gets_a_wider_block():
    r = resort(38.0, 140.0, 0.005)
    lat = np.linspace(38.1, 37.9, 720)
    lng = np.linspace(139.9, 140.1, 720)
    off = np.hypot(lat[:, None] - 38, lng[None, :] - 140)
    cone = np.maximum(0, 1500 - off * 60_000).astype(np.float32)
    s, floor = b.block_of(r, Grid(cone, 139.9, 38.1, 0.2 / 720))
    assert b.LEAST_M * 1.5 < s.metres <= b.LEAST_M * 1.81
    assert floor < 0


def test_the_heights_survive_the_picture():
    heights = np.linspace(-20, 1800, 64 * 80).reshape(80, 64)
    with Image.open(io.BytesIO(b.encode(heights, -50))) as im:
        rgb = np.asarray(im.convert("RGB"), dtype=float)
    back = (rgb[..., 0] * 256 + rgb[..., 1]) * b.STEP_M - 50
    assert np.abs(back - heights).max() <= b.STEP_M / 2
    with pytest.raises(ValueError, match="over"):
        b.encode(heights, 0)


def test_the_index_is_the_catalogues():
    index = json.loads(b.INDEX.read_text())
    resorts = json.loads((b.REPO / "data/japan_resorts.json").read_text())
    assert set(index) == {r["id"] for r in resorts}
    for r in resorts:
        west, north, wide, floor = index[r["id"]]
        s = b.Square(*b.world(north, west), wide / 360)
        assert b.LEAST_M * 0.99 <= s.metres <= b.MOST_M * 1.01
        x, y = b.world(r["coord"]["lat"], r["coord"]["lng"])
        assert 0 < (x - s.x) / s.width < 1 and 0 < (y - s.y) / s.height < 1
        assert floor < (r["baseElevationM"] or 4000)

"""A block of terrain for every resort in Japan (SPEC-japan-resorts "In 3D")."""

import base64
import hashlib
import json
import struct
import zlib
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pytest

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


def unpacked(file: bytes) -> np.ndarray:
    cols, rows = struct.unpack("<HH", file[:4])
    low, high = np.frombuffer(zlib.decompress(file[4:]), np.uint8).reshape(2, rows, cols)
    zigzag = low + high.astype(np.int64) * 256
    off = np.where(zigzag % 2, -(zigzag + 1) // 2, zigzag // 2)
    return off.cumsum(0).cumsum(1)


def test_the_heights_survive_the_file():
    heights = np.random.default_rng(1).uniform(-20, 3800, (80, 64))
    back = unpacked(b.encode(heights, -50)) * b.STEP_M - 50
    assert np.abs(back - heights).max() <= b.STEP_M / 2
    with pytest.raises(ValueError, match="over"):
        b.encode(heights, 0)


def test_the_page_reads_the_same_file():
    # apps/web/tests/block.test.ts reads these bytes
    file = b.encode(np.array([[300.0, 7], [310, 20]]), 0)
    read = base64.b64decode("AgACAHjai/AUYWNiYmAAAAVrAMA=")
    assert unpacked(read).tolist() == unpacked(file).tolist() == [[300, 7], [310, 20]]


@pytest.mark.parametrize("custom", [False, True])
def test_full_rebuild_only_cleans_indexed_terrain(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, custom: bool
):
    out = tmp_path / ("custom" if custom else "terrain")
    out.mkdir()
    monkeypatch.setattr(b, "FOLDER", tmp_path / "terrain")
    monkeypatch.setattr(b, "INDEX", tmp_path / "index.json")
    monkeypatch.setattr(b, "data_dir", lambda: tmp_path)
    b.INDEX.write_text('{"x": [], "gone": []}')
    (tmp_path / "japan_resorts.json").write_text(json.dumps([{**resort(38, 140), "flags": []}]))
    keep = {"x.bin", "x-shade.webp", "source.tif", "notes.txt", "other.bin", "other.webp"}
    obsolete = {"x.webp", "gone.bin", "gone-shade.webp", "gone.webp"}
    for name in keep | obsolete:
        (out / name).write_text("original")
    (out / "archive").mkdir()

    # Stand in for the expensive terrain calculation. Its two outputs are already in place.
    with patch.object(b, "ProcessPoolExecutor") as pool:
        pool.return_value.__enter__.return_value.map.return_value = [("x", (1, 2, 3, 4), True)]
        assert b.main([str(out), "--out", str(out)]) == 0

    assert (out / "archive").is_dir()
    expected = keep | obsolete if custom else keep
    assert {p.name for p in out.iterdir() if p.is_file()} == expected
    assert all((out / name).read_text() == "original" for name in expected)


def test_the_index_is_the_catalogues():
    index = json.loads(b.INDEX.read_text())
    resorts = json.loads((b.REPO / "data/japan_resorts.json").read_text())
    assert set(index) == {r["id"] for r in resorts}
    for r in resorts:
        west, north, wide, floor, *lift = index[r["id"]]
        assert not lift or 1 < lift[0] <= b.MOST_LIFT
        s = b.Square(*b.world(north, west), wide / 360)
        assert b.LEAST_M * 0.99 <= s.metres <= b.MOST_M * 1.01
        x, y = b.world(r["coord"]["lat"], r["coord"]["lng"])
        assert 0 < (x - s.x) / s.width < 1 and 0 < (y - s.y) / s.height < 1
        assert floor < (r["baseElevationM"] or 4000)


def test_a_low_block_is_lifted_and_a_mountain_is_not():
    hill = np.zeros((60, 60))
    hill[20:40, 20:40] = 90
    assert b.lift_of(hill, 3600) == b.MOST_LIFT  # 0.025 of the width
    assert b.lift_of(hill * 2.4, 3600) == 1.5  # 0.06
    assert b.lift_of(hill * 4, 3600) == 1
    mountain = hill * 4
    assert b.raised(mountain, -72, 1, 30) is mountain


def test_a_lifted_block_is_smoother_and_stands_on_the_same_floor():
    rough = 40 + 5.0 * (np.indices((60, 60)).sum(axis=0) % 2)
    drawn = b.raised(rough, 10, 3, 30)
    assert drawn.mean() == pytest.approx(10 + (rough.mean() - 10) * 3, abs=0.5)
    assert np.ptp(drawn) < np.ptp(rough)  # three times as high, and still less rough
    plain = np.full((8, 8), 25.0)
    assert b.raised(plain, 10, 2, 30) == pytest.approx(np.full((8, 8), 40.0))


def test_only_a_resort_with_nothing_mapped_and_no_hill_has_no_terrain():
    step = 0.05 / 180
    flat = Grid(np.zeros((360, 360), dtype=np.float32), 139.95, 38.05, step)
    slope = np.linspace(0, 6000, 360, dtype=np.float32)[:, None].repeat(360, axis=1)
    assert not b.has_terrain(resort(38.0, 140.0, None), flat)
    assert b.has_terrain(resort(38.0, 140.0), flat)  # a low hill, but its runs are mapped
    assert b.has_terrain(resort(38.0, 140.0, None), Grid(slope, 139.95, 38.05, step))


def test_the_flag_is_written_and_taken_back_and_nothing_else_changes():
    rows = b.flagged('[{"id":"a","n":"狭山","flags":[]},{"id":"b","flags":["no_terrain"]}]', {"a"})
    assert rows == '[\n{"id":"a","n":"狭山","flags":["no_terrain"]},\n{"id":"b","flags":[]}\n]\n'


def test_the_committed_catalogue_flags_the_indoor_slope():
    resorts = json.loads((b.REPO / "data/japan_resorts.json").read_text())
    assert [r["id"] for r in resorts if b.NO_TERRAIN in r["flags"]] == ["sayama-ski-area"]


def test_hakubas_own_block_has_not_changed():
    """Pixel for pixel: what is done to the resorts' blocks must not reach the valley's. A
    change meant for it gets a new version in the file's name, and a new line here."""
    built = {
        "dem": "cf5ff4c9e4e7ae97afbdd0cd7bf4b62efef3cb62f52c76a325c95228daae6ea7",
        "shade": "f970e8c405a95b356826a832b38d74be20e8e93307ac01cad464190ec1e0a714",
    }
    for name, digest in built.items():
        data = (b.REPO / "apps/web/public/map" / f"hakuba-{name}-v1.pmtiles").read_bytes()
        assert hashlib.sha256(data).hexdigest() == digest, name

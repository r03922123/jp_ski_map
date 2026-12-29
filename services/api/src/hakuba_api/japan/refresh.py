"""Refresh the nationwide catalogue: `python -m hakuba_api.japan.refresh [folder]`.

Writes data/japan_resorts.json and data/japan_ski_lines/<prefecture>.json. Run by hand, once a
season, and at most once a day (openskidata.org's terms for automated downloads). It downloads
OpenSkiMap's three files, about 1 GB, into `folder` unless they are already there, and reads
Weathernews' list of ski spots to learn which resort each spot reports for. Only the spot ids are
kept; what a spot reports is read live (japan/snow.py).
"""

import json
import math
import re
import sys
import tempfile
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
from pydantic import BaseModel, TypeAdapter

from hakuba_api.common import USER_AGENT, Coord, LocalizedName, data_dir, km
from hakuba_api.japan.catalog import Bounds, JapanResort, Prefecture, Spot
from hakuba_api.japan.snow import SPOT_LIST_URL, SpotRow, parse_spot_list
from hakuba_api.skiruns.models import LiftType, LineString, SkiLine, SkiLines
from hakuba_api.skiruns.refresh import OPENSKIMAP_NAMES, Area, Kind, line_of, write_lines
from hakuba_api.validate import validate_japan

DOWNLOADS = "https://tiles.openskimap.org/geojson"
FILES = ("ski_areas", "runs", "lifts")
# The nearest area within this is the spot's. The two checked by name are 2.3 and 1.7 km off:
# Weathernews puts Heavens Sonohara and Biwako Valley at the foot of their ropeways.
SPOT_MAX_KM = 2.5
# Read and typed out by hand: sled parks beside a ski hill, not ski resorts
NOT_RESORTS = {"36604", "36611"}
# A resort with several spots says which is which. Weathernews' own names are not copied.
SPOT_NAMES = {
    "31603": LocalizedName(en="Annupuri", ja="アンヌプリ"),
    "31604": LocalizedName(en="Niseko Village", ja="ニセコビレッジ"),
    "31605": LocalizedName(en="Grand Hirafu", ja="グラン・ヒラフ"),
    "31618": LocalizedName(en="Hanazono", ja="HANAZONO"),
}

# OpenSkiMap's name → ours, where it lacks a language, repeats itself or is misspelt
NAME_FIXES = {
    "八甲田ロープウェー": LocalizedName(en="Hakkoda Ropeway", ja="八甲田ロープウェー"),
    "たらのきだいスキー場": LocalizedName(en="Taranokidai Ski Area", ja="たらのきだいスキー場"),
    "松山スキー場": LocalizedName(en="Matsuyama Ski Area", ja="松山スキー場"),
    "湯殿山スキー場": LocalizedName(en="Yudonosan Ski Area", ja="湯殿山スキー場"),
    "石鎚スキー場ピクニック園地, Ishizuchi SKi & Snowbaord Resort": LocalizedName(
        en="Ishizuchi Ski & Snowboard Resort", ja="石鎚スキー場"
    ),
    "市営大山スキー場, Monbetsu City Oyama Monbetsu City Oyama": LocalizedName(
        en="Monbetsu City Oyama Ski Area", ja="紋別市営大山スキー場"
    ),
    "八幡平リゾート パノラマスキー場, Hachimantai Resort Panorama Ski Are": LocalizedName(
        en="Hachimantai Resort Panorama Ski Area", ja="八幡平リゾート パノラマスキー場"
    ),
    "Geto Kogen": LocalizedName(en="Geto Kogen", ja="夏油高原スキー場"),
}

# OpenSkiMap's address for these is gone (looked up 2026-12-30). The new one is the resort's, or its
# town's page about it; None where no page was found, so that no link leads nowhere
WEBSITE_FIXES: dict[str, str | None] = {
    # Hiruzen Bear Valley Ski Resort
    "faf2135fc04f308f990ad1b9f2cb4d6690429f75": "https://sites.google.com/view/hiruzen-bearvalleyski/",
    # Miyagi Zao Shichikashuku
    "f82fc2272cf0d77f9a589101bfbdeb2ead1c7065": "https://ski-shichikashuku.com/",
    # Tochio Family Ski Area
    "953e679bef23e436ce15780cff9e6761f7bb2e25": "https://www.tochio.jp/ski/",
    # Memuro
    "05bd878cd5d266f19193853883ca22b0c9ecb712": "https://www.memuro.net/administration/soshiki/kankyoudoboku/shin-arashiyama/",
    # Gosannen Ski Area
    "cfb263f246c8e93b42ca4f2059e23ad31bac1ef8": "https://www.town.misato.akita.jp/archive/contents-1171",
    # Tengamori Ski Area
    "a979ef78bba30eaf069af736536a7717dac2863c": "https://tengamori.com/ski/",
    # Shirakaba Kogen Kokusai Ski
    "f83d2841beb7a3aa4ebbb69ebf0f448637ebb3cc": "https://whitebirch.co.jp/winter-season/kokusai/",
    # Kokusetsu Horotachi Ski Area
    "7d39f9f123a11c4bb7588bb01fc7142b9d2ab993": None,
    # Ani Yuguchinai Ski Area
    "a89aed0b95af5c92cfb4053e547916bb019f1517": None,
    # Suishozan Ski Area
    "ede194a9fb04358d5589f87c9f34e5a0c6a2852b": None,
    # Hijiri Kogen Ski Resort
    "a3a068ad5e81289fe42fec733f75f603c1e88bd0": None,
}

# Closed for good, but still "operating" in OpenSkiMap
CLOSED = {
    # its site, www.gokase.co.jp/ski: no skiing after 2026-07-08 (read 2026-12-30)
    "9b17af6c0bf33c23051ab0be73acc4f0274f0ec1": "Gokase Highland Ski Area",
}

# A resort on a border lists both prefectures in OpenSkiMap. These are where the resort's address
# is, or without one the foot of its lifts (read by hand 2026-12-30)
PREFECTURE_FIXES = {
    "b8707ce6012e2f74b0b83a08604fe24a17e6c842": "JP-06",  # Kuriko International Ski & Resort
    "30e931eaf450495b756ea63f7518a2d9951e4e65": "JP-20",  # Shiga Kogen Yokoteyama Ski Area
    "5be2b17e1c73136cd3316af8895a436f00fc5939": "JP-20",  # Takamine Mountain Park Ski Area
    "784197e38b734c90519106bd31c6df5488aeff31": "JP-20",  # Prince Hotels and Resorts Karuizawa
    "8c1febddad508494caf747442e09a9945d6ad2a1": "JP-20",  # Yunomaru Ski Area
    "ca59c4a4206b7748b4ec9f7ecce911fcc15dddb7": "JP-25",  # Gransnow Okuibuki
    "d5ab56b94772f735862a6cf0812cdc6c272d4ec2": "JP-25",  # Ohana Resort
    "f802bc260a05b407ef30348f8bee5b562748d185": "JP-25",  # Yogo Kogen Resort
    "a5a97a218a4256208c847d2ba8b8c171cdfc4b40": "JP-31",  # Hanamiyama
    "b1d1105afb185343eef3b73ac1fa23c48257f1fa": "JP-32",  # Mizuho Highland
    "3ac7f11f5e2637c98c42737f0042486b529f91e3": "JP-35",  # Tokusagamine Ski Area
}

PREFECTURES = {
    "JP-01": ("Hokkaido", "北海道"), "JP-02": ("Aomori", "青森県"), "JP-03": ("Iwate", "岩手県"),
    "JP-04": ("Miyagi", "宮城県"), "JP-05": ("Akita", "秋田県"), "JP-06": ("Yamagata", "山形県"),
    "JP-07": ("Fukushima", "福島県"), "JP-08": ("Ibaraki", "茨城県"),
    "JP-09": ("Tochigi", "栃木県"),
    "JP-10": ("Gunma", "群馬県"), "JP-11": ("Saitama", "埼玉県"), "JP-12": ("Chiba", "千葉県"),
    "JP-13": ("Tokyo", "東京都"), "JP-14": ("Kanagawa", "神奈川県"), "JP-15": ("Niigata", "新潟県"),
    "JP-16": ("Toyama", "富山県"), "JP-17": ("Ishikawa", "石川県"), "JP-18": ("Fukui", "福井県"),
    "JP-19": ("Yamanashi", "山梨県"), "JP-20": ("Nagano", "長野県"), "JP-21": ("Gifu", "岐阜県"),
    "JP-22": ("Shizuoka", "静岡県"), "JP-23": ("Aichi", "愛知県"), "JP-24": ("Mie", "三重県"),
    "JP-25": ("Shiga", "滋賀県"), "JP-26": ("Kyoto", "京都府"), "JP-27": ("Osaka", "大阪府"),
    "JP-28": ("Hyogo", "兵庫県"), "JP-29": ("Nara", "奈良県"), "JP-30": ("Wakayama", "和歌山県"),
    "JP-31": ("Tottori", "鳥取県"), "JP-32": ("Shimane", "島根県"), "JP-33": ("Okayama", "岡山県"),
    "JP-34": ("Hiroshima", "広島県"), "JP-35": ("Yamaguchi", "山口県"),
    "JP-36": ("Tokushima", "徳島県"), "JP-37": ("Kagawa", "香川県"), "JP-38": ("Ehime", "愛媛県"),
    "JP-39": ("Kochi", "高知県"), "JP-40": ("Fukuoka", "福岡県"), "JP-41": ("Saga", "佐賀県"),
    "JP-42": ("Nagasaki", "長崎県"), "JP-43": ("Kumamoto", "熊本県"), "JP-44": ("Oita", "大分県"),
    "JP-45": ("Miyazaki", "宮崎県"), "JP-46": ("Kagoshima", "鹿児島県"),
    "JP-47": ("Okinawa", "沖縄県"),
}  # fmt: skip


class _Place(BaseModel):
    iso3166_1Alpha2: str  # noqa: N815 (OpenSkiMap's spelling)
    iso3166_2: str | None


class _AreaProps(BaseModel):
    """No defaults: a field OpenSkiMap renames must fail the refresh, not empty the catalogue."""

    id: str
    name: str | None
    status: str | None
    activities: list[str]
    places: list[_Place]
    websites: list[str]


class _AreaFeature(BaseModel):
    properties: _AreaProps
    geometry: dict[str, Any]


def _japanese(features: Path) -> Iterator[dict[str, Any]]:
    """The features in Japan. A file holds one feature per line and the runs are 900 MB, so only
    the lines that name Japan are parsed."""
    with features.open(encoding="utf-8") as lines:
        for text in lines:
            if '"iso3166_1Alpha2":"JP"' in text:
                yield json.loads(text.strip().rstrip(","))


_CJK = re.compile(r"[ぁ-んァ-ヶ一-龠々]")
_IN_BRACKETS = re.compile(r"^(.+?)\s*[(（](.+)[)）]$")


def names_of(raw: str) -> LocalizedName:
    """OpenSkiMap joins a place's names in any order ("ニセコユナイテッド, Niseko United") or puts
    one in brackets ("Sahoro (サホロ)"). The first of each script wins; a romanisation with macrons
    ("Nasupa sukī gāden") only when there is no other."""
    if raw in NAME_FIXES:
        return NAME_FIXES[raw]
    parts = [
        p.strip() for name in raw.split(",") for p in _IN_BRACKETS.sub(r"\1,\2", name).split(",")
    ]
    ja = [p for p in parts if _CJK.search(p)]
    latin = [p for p in parts if not _CJK.search(p) and re.search("[A-Za-z]", p)]
    latin.sort(key=lambda p: not p.isascii())  # stable: keeps their order otherwise
    en = _plain(latin[0]) if latin else ja[0] if ja else raw
    return LocalizedName(en=en, ja=ja[0] if ja else en)


def _plain(name: str) -> str:
    """Without accents: people type "Yachiho Kogen", not "Kōgen"."""
    return unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()


def slug(name: str) -> str:
    words = _plain(name).lower().replace("&", " and ").replace("'", "")
    return re.sub("[^a-z0-9]+", "-", words).strip("-")


Point = tuple[float, float]  # lng, lat


def _rings(geometry: dict[str, Any]) -> list[list[Point]]:
    """Every ring or line of a GeoJSON geometry; a point is one of length 1."""

    def walk(c: Any) -> Iterator[list[Point]]:
        if isinstance(c[0], int | float):
            yield [(c[0], c[1])]
        elif isinstance(c[0][0], int | float):
            yield [(p[0], p[1]) for p in c]
        else:
            for part in c:
                yield from walk(part)

    return list(walk(geometry["coordinates"]))


def km_to(rings: list[list[Point]], at: Coord) -> float:
    """From `at` to the area: 0 inside it, else to its nearest edge."""
    kx = 111.32 * math.cos(math.radians(at.lat))
    inside, best = False, math.inf
    for ring in rings:
        flat = [((x - at.lng) * kx, (y - at.lat) * 111.32) for x, y in ring]
        for (ax, ay), (bx, by) in zip(flat, flat[1:] or flat, strict=False):
            dx, dy = bx - ax, by - ay
            along = max(0.0, min(1.0, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) or 1)))
            best = min(best, math.hypot(ax + along * dx, ay + along * dy))
            if (ay > 0) != (by > 0) and ax + dx * -ay / dy > 0:
                inside = not inside
    return 0.0 if inside else best


def match_spots(
    areas: dict[str, list[list[Point]]], spots: list[SpotRow]
) -> tuple[dict[str, list[str]], list[str]]:
    """OpenSkiMap area id → its spots, and the spots that are nobody's."""
    mine: dict[str, list[str]] = defaultdict(list)
    lost: list[str] = []
    for spot in spots:
        if spot.id in NOT_RESORTS:
            continue
        away, area = min((km_to(rings, spot.coord), a) for a, rings in areas.items())
        if away <= SPOT_MAX_KM:
            mine[area].append(spot.id)
        else:
            lost.append(f"{spot.id} ({away:.1f} km from the nearest resort)")
    return mine, lost


def _base(lines: list[SkiLine], feature: dict[str, Any]) -> tuple[Coord, str]:
    """Where you arrive: the lower end of the lift, or else the run, that starts lowest."""
    for kind, what in (("lift", "lower lift terminal"), ("run", "lower end of a run")):
        ends = [
            (line.properties.min_elevation_m, line)
            for line in lines
            if line.properties.kind == kind
            and line.properties.min_elevation_m is not None
            and isinstance(line.geometry, LineString)
        ]
        if ends:
            line = min(ends, key=lambda e: (e[0], e[1].properties.id))[1]
            assert isinstance(line.geometry, LineString)
            # OpenSkiMap draws a lift upwards and a run downwards
            lng, lat = line.geometry.coordinates[0 if kind == "lift" else -1]
            return Coord(lat=lat, lng=lng), f"openskimap:{line.properties.id} ({what})"
    points = [p for ring in _rings(feature["geometry"]) for p in ring]
    lng, lat = (sum(c) / len(points) for c in zip(*points, strict=True))
    where = f"openskimap:{feature['properties']['id']} (middle of the ski area)"
    return Coord(lat=round(lat, 5), lng=round(lng, 5)), where


def _bounds(lines: list[SkiLine]) -> Bounds | None:
    points = [
        p
        for line in lines
        for ring in (
            [line.geometry.coordinates]
            if isinstance(line.geometry, LineString)
            else line.geometry.coordinates
        )
        for p in ring
    ]
    if not points:
        return None
    lngs, lats = zip(*points, strict=True)
    return Bounds(south=min(lats), west=min(lngs), north=max(lats), east=max(lngs))


def _resort(
    resort_id: str, name: LocalizedName, area: _AreaFeature, lines: list[SkiLine], spots: list[str]
) -> JapanResort:
    lifts: Counter[LiftType] = Counter(
        p.lift_type for line in lines if (p := line.properties).lift_type is not None
    )
    runs = [line.properties for line in lines if line.properties.kind == "run"]
    metres: Counter[Any] = Counter()
    for r in runs:
        if r.difficulty is not None and r.distance_m is not None:
            metres[r.difficulty] += r.distance_m
    lows = [low for line in lines if (low := line.properties.min_elevation_m) is not None]
    highs = [high for line in lines if (high := line.properties.max_elevation_m) is not None]
    listed = (p.iso3166_2 for p in area.properties.places if p.iso3166_2)
    code = PREFECTURE_FIXES.get(area.properties.id) or next(listed)
    en, ja = PREFECTURES[code]
    coord, coord_source = _base(lines, area.model_dump())
    sites = [w for w in area.properties.websites if w.startswith(("https://", "http://"))]
    return JapanResort(
        id=resort_id,
        name=name,
        prefecture=Prefecture(code=code, name=LocalizedName(en=en, ja=ja)),
        coord=coord,
        coord_source=coord_source,
        bounds=_bounds(lines),
        website=WEBSITE_FIXES.get(area.properties.id, sites[0] if sites else None),
        base_elevation_m=min(lows, default=None),
        top_elevation_m=max(highs, default=None),
        lifts=dict(sorted(lifts.items())),
        runs=len(runs),
        run_km={d: round(m / 1000, 1) for d, m in sorted(metres.items())},
        spots=[
            Spot(id=s, name=SPOT_NAMES.get(s) if len(spots) > 1 else None) for s in sorted(spots)
        ],
        openskimap_id=area.properties.id,
        flags=[],
    )


def build(
    areas: Iterator[dict[str, Any]],
    runs: Iterator[dict[str, Any]],
    lifts: Iterator[dict[str, Any]],
    spots: list[SpotRow],
    known: dict[str, str],
) -> tuple[list[JapanResort], dict[str, SkiLines], list[str]]:
    """The catalogue, its lines by prefecture, and the spots no resort was found for.

    A resort is an operating, named OpenSkiMap area outside the ten of Hakuba Valley that
    Weathernews lists, or that has a run or a lift on the map: an area with neither is a pin
    somebody dropped. One in CLOSED is left out. `known` is the last refresh's ids by
    OpenSkiMap id, so links keep working when a name changes."""
    named = {
        a.properties.id: a
        for f in areas
        if (a := _AreaFeature.model_validate(f)).properties.status == "operating"
        and a.properties.name
        and (not a.properties.activities or "downhill" in a.properties.activities)
    }
    ours = {i for i, a in named.items() if a.properties.name in OPENSKIMAP_NAMES}
    if len(ours) != len(OPENSKIMAP_NAMES):
        raise ValueError(f"found {len(ours)} of the ten Hakuba areas: see OPENSKIMAP_NAMES")
    # the ten take their own spots, so none of those goes to a neighbour
    of_area, lost = match_spots({i: _rings(a.geometry) for i, a in named.items()}, spots)

    def area_of(line_areas: list[Area]) -> str | None:
        ids = [a.properties.id for a in line_areas]
        return None if ours & set(ids) else next((i for i in ids if i in named), None)

    lines: dict[str, list[SkiLine]] = defaultdict(list)
    kinds: list[tuple[Kind, Iterator[dict[str, Any]]]] = [("run", runs), ("lift", lifts)]
    for kind, features in kinds:
        for f in features:
            if (line := line_of(kind, f, area_of)) is not None:
                lines[line.properties.resort_id].append(line)

    kept = [
        a
        for i, a in named.items()
        if i not in ours
        and i not in CLOSED
        and (of_area.get(i) or (lines[i] and "downhill" in a.properties.activities))
    ]
    kept.sort(key=lambda a: a.properties.id)
    taken = {known[a.properties.id] for a in kept if a.properties.id in known}
    resorts: list[JapanResort] = []
    by_prefecture: dict[str, list[SkiLine]] = defaultdict(list)
    for a in kept:
        area_id = a.properties.id
        name = names_of(a.properties.name or "")
        resort_id = known.get(area_id)
        if resort_id is None:
            # two hills can share a name; the second carries a piece of its OpenSkiMap id
            resort_id = slug(name.en) or f"osm-{area_id[:8]}"
            if resort_id in taken:
                resort_id = f"{resort_id}-{area_id[:6]}"
            taken.add(resort_id)
        resort = _resort(resort_id, name, a, lines[area_id], of_area.get(area_id, []))
        resorts.append(resort)
        for line in lines[area_id]:
            line.properties.resort_id = resort_id
            by_prefecture[resort.prefecture.code].append(line)
    resorts.sort(key=lambda r: (r.prefecture.code, r.id))
    return (
        resorts,
        {
            code: SkiLines(features=sorted(ls, key=lambda x: (x.properties.kind, x.properties.id)))
            for code, ls in sorted(by_prefecture.items())
        },
        lost,
    )


def twins(resorts: list[JapanResort], max_km: float = 1.0) -> list[str]:
    """Pairs with the same Japanese name side by side: OpenStreetMap may hold one hill twice."""
    return [
        f"{a.id} and {b.id}"
        for i, a in enumerate(resorts)
        for b in resorts[i + 1 :]
        if a.name.ja == b.name.ja and km(a.coord, b.coord) <= max_km
    ]


def download(folder: Path) -> None:
    for name in FILES:
        path = folder / f"{name}.geojson"
        if path.exists():
            continue
        print(f"downloading {path.name}")
        part = path.with_suffix(".part")
        url = f"{DOWNLOADS}/{path.name}"
        with (
            httpx.stream("GET", url, headers={"User-Agent": USER_AGENT}, timeout=120) as r,
            part.open("wb") as out,
        ):
            r.raise_for_status()
            for chunk in r.iter_bytes():
                out.write(chunk)
        part.rename(path)


def _known(catalogue: Path) -> dict[str, str]:
    """Our ids by OpenSkiMap id, as the last refresh left them."""
    if not catalogue.exists():
        return {}
    rows = TypeAdapter(list[dict[str, Any]]).validate_json(catalogue.read_bytes())
    return {r["openskimapId"]: r["id"] for r in rows}


def keep_flags(resorts: list[JapanResort], catalogue: Path) -> None:
    """The flags of the last catalogue: OpenSkiMap has none of them."""
    if not catalogue.exists():
        return
    before = TypeAdapter(list[JapanResort]).validate_json(catalogue.read_bytes())
    flags = {r.openskimap_id: r.flags for r in before}
    for r in resorts:
        r.flags = flags.get(r.openskimap_id, [])


def main(argv: list[str]) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(argv[0]) if argv else Path(tmp)
        folder.mkdir(parents=True, exist_ok=True)
        download(folder)
        spot_list = httpx.get(SPOT_LIST_URL, headers={"User-Agent": USER_AGENT}, timeout=30)
        spot_list.raise_for_status()
        catalogue = data_dir() / "japan_resorts.json"
        before = _known(catalogue)
        resorts, lines, lost = build(
            *(_japanese(folder / f"{name}.geojson") for name in FILES),
            spots=parse_spot_list(spot_list.json()),
            known=before,
        )
    keep_flags(resorts, catalogue)
    if errors := validate_japan(resorts, lines):
        raise SystemExit("\n".join(errors))
    rows = [
        json.dumps(r.model_dump(by_alias=True), ensure_ascii=False, separators=(",", ":"))
        for r in resorts
    ]
    catalogue.write_text("[\n" + ",\n".join(rows) + "\n]\n", encoding="utf-8")
    out = data_dir() / "japan_ski_lines"
    out.mkdir(exist_ok=True)
    for old in out.glob("JP-*.json"):
        old.unlink()
    for code, features in lines.items():
        write_lines(out / f"{code}.json", features)
    now = {r.id for r in resorts}
    print(f"{len(resorts)} resorts, {sum(bool(r.spots) for r in resorts)} with a Weathernews spot")
    print("gone since the last refresh:", sorted(set(before.values()) - now) or "none")
    print("spots without a resort:", lost or "none")
    print("maybe the same hill twice:", twins(resorts) or "none")


if __name__ == "__main__":
    main(sys.argv[1:])

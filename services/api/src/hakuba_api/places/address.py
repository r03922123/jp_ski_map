"""Hakuba Valley address lookup: local lodging address match + GSI AddressSearch fallback.

When a user pastes an address (Japanese or English) after a hotel name search finds nothing,
this module extracts the locality and lot number, checks the local lodging snapshot's
`address` fields first (0 ms, returns the hotel itself), and falls back to Japan's
Geospatial Information Authority (GSI) AddressSearch API when no local lodging matches.
"""

import re
import unicodedata
from dataclasses import dataclass
from typing import Annotated

import httpx
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from hakuba_api.common.cache import TtlCache
from hakuba_api.common.geo import Coord, in_hakuba, km
from hakuba_api.common.ratelimit import spend_upstream
from hakuba_api.common.timing import timed
from hakuba_api.common.upstream import USER_AGENT, UpstreamError
from hakuba_api.places.models import Place

GSI_URL = "https://msearch.gsi.go.jp/address-search/AddressSearch"
GSI_TIMEOUT_S = 2.0

_cache = TtlCache[str, list["GsiHit"]](ttl_s=24 * 3600)

_STRICT = ConfigDict(strict=True, allow_inf_nan=False)

# Postal codes like 〒399-9301, 〒3999301, or 399-9301.
_POSTAL_RE = re.compile(r"〒\s*\d{3}-?\d{4}|\b\d{3}-\d{4}\b")
_HAKUBA_POSTAL_RE = re.compile(r"(?:399-?9[234]\d{2}|398-?0001)")
# Room/apartment suffixes so "201号室" or "Apt 3B" don't pollute lot numbers.
_ROOM_RE = re.compile(r"(?i)\d+\s*号室|\b(?:apt|room|unit)\.?\s*[a-z0-9-]+\b")
# Japanese "の/ノ" connector between lot digits ("5221の1" -> "5221-1") and trailing 番地/番/号.
_NO_SEP_RE = re.compile(r"(\d+)[のノ](\d+)")
_BANCHI_RE = re.compile(r"(\d+(?:-\d+)*)\s*(?:番地|番|号)")
# Standalone lot / block numbers (e.g. "5221", "3020-868"); excludes "24sweets" / "24スイーツ".
_LOT_RE = re.compile(r"(?<![a-zA-Z0-9-])(\d+(?:-\d+)*)(?![a-zA-Z0-9-\u3040-\u30ff])")
_HAS_JAPANESE_RE = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")

_TC_SC_TO_JA: tuple[tuple[str, str], ...] = (
    ("長野縣", "長野県"),
    ("长野县", "長野県"),
    ("北安昙郡", "北安曇郡"),
    ("白马村", "白馬村"),
    ("白马", "白馬"),
    ("千國", "千国"),
)

_MUNICIPALITIES: tuple[tuple[str, str], ...] = (
    ("白馬村", "白馬村"),
    ("白马村", "白馬村"),
    ("hakuba-mura", "白馬村"),
    ("hakuba village", "白馬村"),
    ("hakuba", "白馬村"),
    ("白馬", "白馬村"),
    ("白马", "白馬村"),
    ("小谷村", "小谷村"),
    ("otari-mura", "小谷村"),
    ("otari village", "小谷村"),
    ("otari", "小谷村"),
    ("小谷", "小谷村"),
    ("大町市", "大町市"),
    ("omachi city", "大町市"),
    ("omachi", "大町市"),
    ("大町", "大町市"),
)

# Order matters: 千国乙 / 千国甲 must precede 千国.
_DISTRICTS: tuple[tuple[str, str], ...] = (
    ("千国乙", "千国乙"),
    ("千國乙", "千国乙"),
    ("chikuniotsu", "千国乙"),
    ("chikuni-otsu", "千国乙"),
    ("chikuni otsu", "千国乙"),
    ("千国甲", "千国甲"),
    ("千國甲", "千国甲"),
    ("chikuniko", "千国甲"),
    ("chikuni-ko", "千国甲"),
    ("chikuni ko", "千国甲"),
    ("千国", "千国"),
    ("千國", "千国"),
    ("chikuni", "千国"),
    ("北城", "北城"),
    ("hokujo", "北城"),
    ("神城", "神城"),
    ("kamishiro", "神城"),
    ("大字平", "平"),
    ("taira", "平"),
)

_DISTRICT_MUNICIPALITY: dict[str, str] = {
    "北城": "白馬村",
    "神城": "白馬村",
    "千国乙": "小谷村",
    "千国甲": "小谷村",
    "千国": "小谷村",
    "平": "大町市",
}

# Other Hakuba Valley address words that confirm a query targets this region
# (prefecture-only "長野県"/"nagano" is excluded so Matsumoto/Nagano City addresses abstain).
_OTHER_LOCALITIES = (
    "北安曇郡",
    "北安昙郡",
    "kitaazumi",
    "八方",
    "happo",
    "和田野",
    "wadano",
    "エコーランド",
    "echoland",
    "みそら野",
    "misorano",
    "飯森",
    "iimori",
    "飯田",
    "新田",
    "切久保",
    "落倉",
    "栂池",
    "tsugaike",
    "乗鞍",
    "norikura",
)


@dataclass(frozen=True)
class ParsedAddress:
    municipality: str | None
    district: str | None
    lots: tuple[str, ...]
    cleaned_ja: str | None  # Japanese query for GSI when input already has Japanese


@dataclass(frozen=True)
class GsiHit:
    title: str
    coord: Coord


class _GsiGeometry(BaseModel):
    model_config = _STRICT

    coordinates: Annotated[list[float], Field(min_length=2, max_length=2)]  # [lng, lat]


class _GsiProperties(BaseModel):
    model_config = _STRICT

    title: str


class _GsiFeature(BaseModel):
    model_config = _STRICT

    geometry: _GsiGeometry
    properties: _GsiProperties


_gsi_adapter = TypeAdapter(list[_GsiFeature])


def clear_cache() -> None:
    _cache.clear()


def _normalize_addr(text: str) -> str:
    nfkc = unicodedata.normalize("NFKC", text)
    # Normalize dash/minus glyphs used in Japanese addresses (12840−1); keep katakana ー in words.
    for ch in ("−", "―", "‐", "–", "—"):
        nfkc = nfkc.replace(ch, "-")
    nfkc = re.sub(r"(?<=\d)ー(?=\d)", "-", nfkc)
    return " ".join(nfkc.split())


def _find_first(lowered: str, table: tuple[tuple[str, str], ...]) -> str | None:
    for pattern, canonical in table:
        if pattern.isascii():
            if re.search(rf"(?<![a-z0-9]){re.escape(pattern)}(?![a-z0-9])", lowered):
                return canonical
        elif pattern in lowered:
            return canonical
    return None


def parse_hakuba_address(query: str) -> ParsedAddress | None:
    """Parse a Hakuba Valley street/lot address, or return None if `query` isn't one."""
    norm = _normalize_addr(query)
    if not norm:
        return None
    has_hakuba_postal = bool(_HAKUBA_POSTAL_RE.search(norm))
    stripped = _POSTAL_RE.sub(" ", norm)
    stripped = _ROOM_RE.sub(" ", stripped)
    stripped = _NO_SEP_RE.sub(r"\1-\2", stripped)
    stripped = _BANCHI_RE.sub(r"\1", stripped)
    stripped = " ".join(stripped.split())
    lowered = stripped.casefold()

    municipality = _find_first(lowered, _MUNICIPALITIES)
    district = _find_first(lowered, _DISTRICTS)
    if district is None and municipality == "大町市" and "平" in lowered:
        district = "平"

    has_locality = bool(
        municipality
        or district
        or has_hakuba_postal
        or any(
            (loc in lowered if not loc.isascii() else re.search(rf"\b{loc}\b", lowered))
            for loc in _OTHER_LOCALITIES
        )
    )
    if not has_locality:
        return None

    lots = tuple(dict.fromkeys(_LOT_RE.findall(stripped)))
    if not lots:
        return None

    cleaned_ja: str | None = None
    if _HAS_JAPANESE_RE.search(stripped):
        ja = stripped.replace("大字", "")
        for src, dst in _TC_SC_TO_JA:
            ja = ja.replace(src, dst)
        ja = re.sub(r"^日本\s*|\s*日本$", "", ja).strip()
        cleaned_ja = ja
    return ParsedAddress(
        municipality=municipality or (_DISTRICT_MUNICIPALITY.get(district) if district else None),
        district=district,
        lots=lots,
        cleaned_ja=cleaned_ja,
    )


def _districts_compatible(a: str | None, b: str | None) -> bool:
    if a is None or b is None or a == b:
        return True
    # "千国" matches "千国乙" / "千国甲" when one side omits the sub-division.
    return {a, b} <= {"千国", "千国乙"} or {a, b} <= {"千国", "千国甲"}


def match_lodging_by_address(
    parsed: ParsedAddress,
    lodgings: list[Place],
    near: Coord,
    limit: int,
) -> list[Place]:
    """Return lodgings whose `address` matches `parsed` (lot number + compatible locality)."""
    wanted_lots = set(parsed.lots)
    scored: list[tuple[int, float, Place]] = []
    for p in lodgings:
        if not p.address:
            continue
        addr_norm = _POSTAL_RE.sub(" ", _normalize_addr(p.address))
        addr_lots = set(_LOT_RE.findall(addr_norm))
        if not (wanted_lots & addr_lots):
            continue
        addr_lower = addr_norm.casefold()
        addr_muni = _find_first(addr_lower, _MUNICIPALITIES)
        addr_dist = _find_first(addr_lower, _DISTRICTS)
        if addr_dist is None and addr_muni == "大町市" and "平" in addr_lower:
            addr_dist = "平"
        if not _districts_compatible(parsed.district, addr_dist):
            continue
        if parsed.municipality and addr_muni and parsed.municipality != addr_muni:
            continue
        # Rank exact district matches above district-less address matches, then by distance.
        specificity = (2 if parsed.district and addr_dist else 0) + (
            1 if parsed.municipality and addr_muni else 0
        )
        scored.append((-specificity, km(near, p.coord), p))
    scored.sort(key=lambda item: (item[0], item[1]))
    return [p for _, _, p in scored[:limit]]


def _gsi_queries(parsed: ParsedAddress) -> list[str]:
    """Candidate Japanese queries for GSI AddressSearch, most specific first."""
    candidates: list[str] = []
    if parsed.cleaned_ja:
        candidates.append(parsed.cleaned_ja)
    canonical = "".join(
        part for part in (parsed.municipality, parsed.district, parsed.lots[0]) if part
    )
    if canonical and canonical not in candidates:
        candidates.append(canonical)
    return candidates


def _fetch_gsi(query: str, timeout_s: float) -> list[GsiHit]:
    key = query.strip()
    if (cached := _cache.get(key)) is not None:
        return cached
    spend_upstream("gsi")
    try:
        with timed("gsi"):
            response = httpx.get(
                GSI_URL,
                params={"q": key},
                headers={"User-Agent": USER_AGENT},
                timeout=timeout_s,
            )
        response.raise_for_status()
    except httpx.HTTPError as e:
        status = e.response.status_code if isinstance(e, httpx.HTTPStatusError) else ""
        raise UpstreamError("gsi", f"{type(e).__name__} {status}".rstrip()) from e
    try:
        features = _gsi_adapter.validate_python(response.json())
    except (ValueError, ValidationError) as e:
        raise UpstreamError("gsi", "malformed response") from e
    hits = [
        GsiHit(
            title=f.properties.title,
            coord=Coord(lat=f.geometry.coordinates[1], lng=f.geometry.coordinates[0]),
        )
        for f in features
    ]
    hits = [h for h in hits if in_hakuba(h.coord)]
    _cache.set(key, hits)
    return hits


def search_gsi(parsed: ParsedAddress, limit: int, timeout_s: float = GSI_TIMEOUT_S) -> list[GsiHit]:
    """Geocode `parsed` via GSI AddressSearch, trying canonical Japanese form if needed."""
    for q in _gsi_queries(parsed):
        hits = _fetch_gsi(q, timeout_s)
        if hits:
            return hits[:limit]
    return []

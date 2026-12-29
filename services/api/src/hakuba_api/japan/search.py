"""The nationwide resorts in the search box (SPEC-place-search v1.19).

Opt-in: only the map's own box asks for them. The From and To boxes, the MCP tools and the search
evals keep the Hakuba-only answer, because no trip can be planned to these resorts.
"""

from collections.abc import Callable
from functools import cache

from hakuba_api.common import Coord, UpstreamError, in_service_area, km
from hakuba_api.japan.catalog import RESORT_PREFIX, JapanResort, load_japan_resorts, resorts_by_id
from hakuba_api.places.index import (
    Entry,
    Hit,
    asks_for_resort,
    normalize,
    only_lodging_words,
    rank,
    tokenize,
)
from hakuba_api.places.query import Category, clean_query, parse_intent
from hakuba_api.places.rerank import is_out_of_scope
from hakuba_api.places.suggest import Suggestion, load_index

# Names people type that OpenStreetMap doesn't have (older or sponsored ones)
ALIASES = {
    "arai-snow-resort": ["Lotte Arai Resort", "ロッテアライリゾート"],
    "hoshino-resorts-nekoma-mountain": ["Alts Bandai", "アルツ磐梯", "ネコママウンテン"],
}
# A word of the name spelled or half typed scores 75 or more; below that it is a guess at a typo
SPELLED = 75
# Rows kept for them when a place in Hakuba matches at least as well
GUEST_ROWS = 2


def _entry(r: JapanResort) -> Entry:
    areas = [
        n
        for s in r.spots
        if s.name  # also with the resort's name in front: "niseko hirafu"
        for n in (s.name.en, s.name.ja, f"{r.name.en} {s.name.en}", f"{r.name.ja} {s.name.ja}")
    ]
    detail = f"Ski resort · {r.prefecture.name.en}"
    names = [*areas, *ALIASES.get(r.id, [])]
    return Entry(RESORT_PREFIX + r.id, "resort", r.name.en, r.name.ja, names, r.coord, detail)


@cache
def japan_entries() -> list[Entry]:
    return [_entry(r) for r in load_japan_resorts()]


def _suggestion(e: Entry, hit: Hit | None = None) -> Suggestion:
    return Suggestion(
        id=e.id,
        kind="resort",
        name=e.name,
        name_ja=e.name_ja,
        coord=e.coord,
        detail=e.detail,
        match=hit.match if hit else None,
        source="index",
        category="resorts",
    )


def resolve_japan(place_id: str) -> Suggestion | None:
    r = resorts_by_id().get(place_id.removeprefix(RESORT_PREFIX))
    return _suggestion(_entry(r)) if r and place_id.startswith(RESORT_PREFIX) else None


def _nearest(near: Coord, limit: int) -> list[Suggestion]:
    """Every resort of the country by distance, Hakuba's among them."""
    hakuba = [e for e in load_index() if e.kind == "resort" and ":" not in e.id]
    away = sorted((km(near, e.coord), e.id, e) for e in [*hakuba, *japan_entries()])
    return [
        _suggestion(e).model_copy(
            update={"distance_m": round(d * 1000), "distance_kind": "straight-line"}
        )
        for d, _, e in away[:limit]
    ]


def _named(text: str, near: Coord) -> list[Hit]:
    """Names that fit equally well go by size, not distance: from Hakuba little Niseko Moiwa is
    nearer than Niseko United, and "niseko" means the second."""
    lifts = {RESORT_PREFIX + r.id: sum(r.lifts.values()) for r in load_japan_resorts()}
    hits = rank(japan_entries(), text, near, len(lifts))
    return sorted(hits, key=lambda h: (-h.score, -lifts[h.entry.id]))


def suggest_with_japan(
    query: str,
    near: Coord,
    limit: int,
    category: Category | None,
    hakuba: Callable[[bool], list[Suggestion]],
) -> list[Suggestion]:
    """`hakuba(use_photon)` with the nationwide resorts added: ahead of it when their name fits
    the query better than anything in the valley, else in the last rows."""
    text = clean_query(query).strip()
    if category == "resorts" and not text and not in_service_area(near):
        return _nearest(near, limit)
    # a chip for another kind of place, "hotel" or "coffee near Happo": nothing here is one
    other = category != "resorts" and (only_lodging_words(text) or parse_intent(text))
    if not text or category not in (None, "resorts") or other:
        return hakuba(True)
    hits = _named(text, near)[:limit]
    guests = [_suggestion(h.entry, h) for h in hits]
    if is_out_of_scope(text):
        return guests
    if not hits:
        return hakuba(True)
    best = rank(load_index(), text, near, 1)
    # "norikura" and "happo" are places in the valley first, whatever else starts that way
    valley = asks_for_resort(tokenize(normalize(text))) and best
    ahead = not valley and (not best or hits[0].score > best[0].score)
    try:
        # Photon can only add cafés and the like; a name we know needn't wait for it
        local = hakuba(not (ahead and hits[0].score >= SPELLED))
    except UpstreamError:
        local = []  # the resorts found here are an answer
    if ahead:
        return (guests + local)[:limit]
    spelled = [g for g, h in zip(guests, hits, strict=True) if h.score >= SPELLED][:GUEST_ROWS]
    return local[: limit - len(spelled)] + spelled

"""Search-as-you-type: L1 prefix cache, then the Meilisearch → BGE-M3 cascade when it is on;
otherwise the local index, Photon (1.5s), and Stage-2 semantic rerank."""

import logging
import re
from functools import cache

from hakuba_api.bus.models import load_stops
from hakuba_api.catalog import load_resorts
from hakuba_api.common import ApiModel, Coord, TtlCache, UpstreamError, in_hakuba
from hakuba_api.places import cascade
from hakuba_api.places.address import (
    ParsedAddress,
    match_lodging_by_address,
    parse_hakuba_address,
    search_gsi,
)
from hakuba_api.places.index import (
    Entry,
    Hit,
    Kind,
    asks_for_resort,
    build_index,
    fits_lodging_words,
    normalize,
    only_lodging_words,
    rank,
    shares_distinctive_word,
    tokenize,
)
from hakuba_api.places.lodging import (
    Place,
    load_aliases_file,
    load_lodging,
    load_readings_file,
    readings_by_id,
    reviewed_aliases,
)
from hakuba_api.places.near import DistanceKind, Distances, Matrix, distances
from hakuba_api.places.photon import nearby_photon, search_photon
from hakuba_api.places.query import (
    FOOD_TAGS,
    ONSEN_TAGS,
    Category,
    Intent,
    clean_query,
    parse_intent,
)
from hakuba_api.places.rerank import (
    distinctive_iou,
    geo_decay,
    is_out_of_scope,
    passes_abstention_gate,
    prominence_prior,
    rerank_score,
)

log = logging.getLogger(__name__)

MIN_LOCAL_HITS = 3  # fewer than this → ask Photon too
MIN_PHOTON_QUERY_LEN = 3
SUGGEST_PHOTON_TIMEOUT_S = 1.5
# A kind of place has no local answer to fall back on, and from Vercel Photon takes 1.0 to 1.5 s
CATEGORY_PHOTON_TIMEOUT_S = 4.0
DEDUPE_M = 50
# Chinese words for a hotel. Only a fallback: 白馬飯店 is a real restaurant here.
_CHINESE_HOTEL = re.compile("飯店|饭店|酒店|旅馆")

_suggest_cache = TtlCache[tuple[object, ...], list["Suggestion"]]("places:suggest", max_size=1024)


def clear_cache() -> None:
    _suggest_cache.clear()


class Suggestion(ApiModel):
    id: str
    kind: Kind
    name: str
    name_ja: str | None
    coord: Coord
    detail: str | None
    match: tuple[int, int] | None  # span of `name` to highlight
    source: str  # "index" | "photon" | "gmaps-link"
    # the UI chip the place belongs to; None for an address, a link or an unknown OSM place
    category: Category | None = None
    # from the place the list is measured from, on the rows that are ordered by it
    distance_m: int | None = None
    distance_kind: DistanceKind | None = None


@cache
def load_index() -> list[Entry]:

    return build_index(
        load_stops(),
        load_resorts(),
        load_lodging(),
        readings=readings_by_id(load_readings_file()),
        aliases=reviewed_aliases(load_aliases_file()),
    )


def _from_entry(e: Entry, match: tuple[int, int] | None = None) -> Suggestion:
    return Suggestion(
        id=e.id,
        kind=e.kind,
        name=e.name,
        name_ja=e.name_ja,
        coord=e.coord,
        detail=e.detail,
        match=match,
        source="index",
    )


def _from_hit(h: Hit) -> Suggestion:
    return _from_entry(h.entry, h.match)


def from_place(p: Place) -> Suggestion:
    kind: Kind = "lodging" if p.kind != "other" else "place"
    return Suggestion(
        id=p.id,
        kind=kind,
        name=p.name,
        name_ja=p.name_ja,
        coord=p.coord,
        detail=p.address or p.kind.replace("_", " ").title(),
        match=None,
        source=p.source,
    )


def _close(a: Coord, b: Coord) -> bool:
    return abs(a.lat - b.lat) < DEDUPE_M / 111_000 and abs(a.lng - b.lng) < DEDUPE_M / 90_000


KIND_CATEGORY: dict[str, Category] = {"resort": "resorts", "stop": "stops", "lodging": "stays"}
CATEGORY_KIND: dict[Category, Kind] = {v: k for k, v in KIND_CATEGORY.items()}  # type: ignore[misc]
NEARBY_RADIUS_KM = 3.0
VALLEY_RADIUS_KM = 15.0  # when nothing of the kind asked for is nearer
OSM_LABELS = {
    "cafe": "Café",
    "coffee": "Coffee shop",
    "restaurant": "Restaurant",
    "fast_food": "Fast food",
    "bar": "Bar",
    "pub": "Pub",
    "food_court": "Food court",
    "bakery": "Bakery",
    "public_bath": "Onsen",
    "spa": "Spa",
    "hot_spring": "Hot spring",
}


def suggest(
    query: str,
    near: Coord,
    limit: int,
    entries: list[Entry] | None = None,
    use_photon: bool = True,
    category: Category | None = None,
    routing: Matrix | None = None,
) -> list[Suggestion]:
    """Search-as-you-type. `category` (a UI chip) keeps only that kind of place; without it a
    query like "coffee near Happo" gets its category from the words (`intent.parse_intent`).
    Every page is deduplicated by place identity and tagged with its category. "Nearest" means
    on foot with `routing`, and in a straight line without it (`places/near.py`)."""
    intent = parse_intent(clean_query(query)) if category is None else None
    if category is not None or intent is not None:
        page = _category_suggest(query, near, limit, category, intent, entries, use_photon, routing)
    else:
        page = _name_suggest(query, near, limit, entries, use_photon, routing)
    return [_tagged(s) for s in dedupe(page)][:limit]


def _tagged(s: Suggestion) -> Suggestion:
    if s.category is not None or s.kind not in KIND_CATEGORY:
        return s
    return s.model_copy(update={"category": KIND_CATEGORY[s.kind]})


def dedupe(page: list[Suggestion]) -> list[Suggestion]:
    """One row per place: the same id once, and one lodging or OSM place per name (Overture
    lists "Hotel Goryukan" twice, 2 km apart; the first, better-ranked one stays). Stops keep
    same-named twins: they are the two sides of a road, with different buses."""
    seen_ids: set[str] = set()
    seen_names: set[tuple[str, str]] = set()
    out: list[Suggestion] = []
    for s in page:
        name_key = (s.kind, normalize(s.name))
        if s.id in seen_ids or (s.kind in ("lodging", "place") and name_key in seen_names):
            continue
        seen_ids.add(s.id)
        seen_names.add(name_key)
        out.append(s)
    return out


def _anchor(text: str | None, near: Coord, index: list[Entry]) -> Coord:
    """Where "near <place>" points: the best index match ("happo" → Happo-One), else `near`."""
    if not text:
        return near
    hits = rank(index, text, near, 1)
    return hits[0].entry.coord if hits else near


def _ranked(
    entries: list[Entry], query: str, near: Coord, limit: int, routing: Matrix | None
) -> list[Hit]:
    """`rank`, with equally good names ordered by the walk to them."""
    hits = rank(entries, query, near, len(entries))
    if len(hits) < 2:
        return hits
    # only names as good as the last one that fits can still move onto the page
    worst = hits[:limit][-1].score
    hits = [h for h in hits if h.score >= worst]
    if len({h.score for h in hits}) == len(hits):
        return hits[:limit]  # no two alike: distance decides nothing
    walks = distances(near, [(h.entry.id, h.entry.coord) for h in hits], routing)
    return sorted(hits, key=lambda h: (-h.score, walks.order(h.entry.id, h.entry.coord)))[:limit]


def _measured(s: Suggestion, walks: Distances) -> Suggestion:
    metres, kind = walks.of(s.id, s.coord)
    return s.model_copy(update={"distance_m": metres, "distance_kind": kind})


def _category_suggest(
    query: str,
    near: Coord,
    limit: int,
    category: Category | None,
    intent: Intent | None,
    entries: list[Entry] | None,
    use_photon: bool,
    routing: Matrix | None,
) -> list[Suggestion]:
    index = entries if entries is not None else load_index()
    cat: Category = category or (intent.category if intent else "food")
    text = clean_query(query).strip()
    if cat in CATEGORY_KIND:  # our own index: resorts, stops, stays
        kind = CATEGORY_KIND[cat]
        pool = [e for e in index if e.kind == kind]
        anchor = _anchor(intent.anchor, near, index) if intent else near
        if intent or not text:  # "stays near goryu" or an empty box under a chip: nearest
            walks = distances(anchor, [(e.id, e.coord) for e in pool], routing)
            pool.sort(key=lambda e: walks.order(e.id, e.coord))
            return [_measured(_from_entry(e), walks) for e in pool[: limit * 2]]
        return [_from_hit(h) for h in _ranked(pool, text, near, limit * 2, routing)]
    if not use_photon:
        return []
    tags = intent.tags if intent else ONSEN_TAGS if cat == "onsen" else FOOD_TAGS
    named: list[tuple[Place, str]] = []
    found: list[tuple[Place, str]] = []
    anchor = _anchor(intent.anchor if intent else None, near, index)
    try:
        if intent is None and text:  # a name typed under the chip: "Lion" with Food & drink
            named = nearby_photon(
                near, tags, limit, query=text, timeout_s=CATEGORY_PHOTON_TIMEOUT_S
            )
        # a narrow kind may have none close by ("coffee near Cortina"): further away, but
        # still that kind
        radii = (NEARBY_RADIUS_KM, VALLEY_RADIUS_KM) if intent else (NEARBY_RADIUS_KM,)
        for radius_km in radii:
            if found or len(named) >= limit:
                break
            found = nearby_photon(
                anchor, tags, limit, radius_km=radius_km, timeout_s=CATEGORY_PHOTON_TIMEOUT_S
            )
    except UpstreamError as e:  # Photon is the only source here: what it gave so far
        log.warning("photon category search failed: %s", e)
        if not named and not found:  # "no cafés" would be a guess: nobody answered
            raise
    # what the name matched keeps Photon's order; the rest goes by the distance each row shows
    walks = distances(anchor, [(p.id, p.coord) for p, _ in named + found], routing)
    found = sorted(found, key=lambda f: walks.order(f[0].id, f[0].coord))
    return [_from_osm(p, value, walks, cat) for p, value in named + found]


def _from_osm(p: Place, osm_value: str, walks: Distances, cat: Category | None) -> Suggestion:
    metres, kind = walks.of(p.id, p.coord)
    label = OSM_LABELS.get(osm_value, osm_value.replace("_", " ").capitalize() or "Place")
    return Suggestion(
        id=p.id,
        kind="place",
        name=p.name,
        name_ja=None,
        coord=p.coord,
        detail=f"{label} · {round(metres, -1)} m",
        match=None,
        source="photon",
        category=cat,
        distance_m=metres,
        distance_kind=kind,
    )


_OSM_CATEGORY: dict[str, Category] = {
    **{t.split(":")[1]: "food" for t in FOOD_TAGS},
    **{t.split(":")[1]: "onsen" for t in ONSEN_TAGS},
}
RESOLVE_RADIUS_KM = 0.1


def resolve_place(place_id: str, at: Coord | None) -> Suggestion | None:
    """A place by the id search gave it, so a route link can name its ends after a reload.

    Our own places (resorts, stops, lodging) resolve from the index. An OpenStreetMap place
    from Photon ("osm:node/123", e.g. a café) has no lookup by id, so it resolves only with
    the link's coordinate `at`: the matching id among Photon's places right there."""
    if (e := next((e for e in load_index() if e.id == place_id), None)) is not None:
        return _tagged(_from_entry(e))
    if not place_id.startswith("osm:") or at is None:
        return None
    try:
        found = nearby_photon(at, (), 10, radius_km=RESOLVE_RADIUS_KM)
    except UpstreamError as e:
        log.warning("photon resolve failed: %s", e)
        raise
    for p, value in found:
        if p.id == place_id:
            cat = _OSM_CATEGORY.get(value) or ("stays" if p.kind != "other" else None)
            ours = cat in ("food", "onsen")
            s = _from_osm(p, value, Distances(at), cat) if ours else from_place(p)
            detail = OSM_LABELS.get(value) if ours else s.detail
            return s.model_copy(
                update={
                    "category": cat,
                    "detail": detail,
                    "distance_m": None,
                    "distance_kind": None,
                }
            )
    return None


def _resorts_first(query: str, near: Coord, index: list[Entry]) -> list[Suggestion]:
    """For a query of only area words ("Goryu", "Hakuba Gor") the resort itself, as the
    lexical ranker already does with RESORT_PROMINENCE. Meilisearch's page has no such prior,
    and on production "Goryu" gave three bus stops and a hotel twice, but no resort."""
    if not asks_for_resort(tokenize(normalize(query))):
        return []
    resorts = [e for e in index if e.kind == "resort" and ":" not in e.id]
    return [_from_hit(h) for h in rank(resorts, query, near, 2)]


def _name_suggest(
    query: str,
    near: Coord,
    limit: int,
    entries: list[Entry] | None,
    use_photon: bool,
    routing: Matrix | None,
) -> list[Suggestion]:
    query = clean_query(query)  # pasted hotel-site URLs and page titles → the name
    if is_out_of_scope(query):
        return []
    if kind_only := only_lodging_words(query):
        query = query.rstrip("sS")  # "hotels" asks for what "hotel" does
    cache_key: tuple[object, ...] | None = None
    if entries is None:
        cache_key = (
            normalize(query),
            round(near.lat, 3),
            round(near.lng, 3),
            limit,
            use_photon,
            routing is not None,
            id(cascade.semantic_hits),  # evals swap it: never serve another engine's page
        )
        if (cached := _suggest_cache.get(cache_key)) is not None:
            return cached

    index = entries if entries is not None else load_index()
    # An address goes to the address lookup as before; Meilisearch would match its words partly.
    # Nor does it know where the user looks: "ホテル" matches a hundred names equally well, and only
    # the distance tells them apart. The local ranker below goes by it.
    cascade_on = entries is None and not kind_only and parse_hakuba_address(query) is None
    known = {e.id: e for e in index}

    def by_walk(ids: list[str]) -> list[str]:
        here = [(i, known[i].coord) for i in ids if i in known]
        walks = distances(near, here, routing)
        coords = dict(here)
        return sorted(ids, key=lambda i: walks.order(i, coords[i]) if i in coords else (True, 0))

    if (
        cascade_on
        and (ids := cascade.cascade_page(query, min(limit, cascade.PAGE), by_walk)) is not None
    ):
        local = dedupe(
            _resorts_first(query, near, index) + [_from_entry(known[i]) for i in ids if i in known]
        )
        # restaurants and konbini are found through Photon only (ADR-0010), as on the lexical path
        page = (local + (_photon_extra(query, limit, local) if use_photon else []))[:limit]
        if cache_key is not None and (not use_photon or len(local) >= MIN_LOCAL_HITS):
            _suggest_cache.set(cache_key, page)
        return page

    if kind_only:  # somewhere to stay before the bus stop at its door, which carries its name
        stays = [e for e in index if e.kind == "lodging"]
        others = [e for e in index if e.kind != "lodging"]
        hits = _ranked(stays, query, near, limit, routing)
        hits = (hits + _ranked(others, query, near, limit, routing))[:limit]
    else:
        hits = _ranked(index, query, near, limit, routing)
    if not hits and _CHINESE_HOTEL.search(query):
        retry = _CHINESE_HOTEL.sub("ホテル", query)
        if retry_hits := _ranked(index, retry, near, limit, routing):
            query, hits = retry, retry_hits

    if not hits and (parsed_addr := parse_hakuba_address(query)) is not None:
        addr_hits = _address_suggestions(
            parsed_addr, near, limit, include_lodging=entries is None, use_remote=use_photon
        )
        if addr_hits:
            return addr_hits[:limit]

    # Appended after lexical hits, so a full page of them leaves no room: skip the call.
    meaning = cascade.semantic_hits(query, limit) if len(hits) < limit else []
    local = [_from_hit(h) for h in hits]
    # Page order: lexical, then Photon, then Stage-2 reranked semantic hits.
    # Give any semantic matches a chance to pass the same checks as usual.
    failure: UpstreamError | None = None
    try:
        extra = _photon_extra(query, limit, local) if use_photon else []
    except UpstreamError as exc:
        failure = exc
        extra = []
    page = local + extra
    seen = {s.id for s in page}

    if meaning:
        scored_semantic: list[tuple[float, Entry]] = []
        for entry_id, sem_score in meaning:
            e = known.get(entry_id)
            if e is None or entry_id in seen or any(_close(e.coord, s.coord) for s in extra):
                continue
            seen.add(entry_id)
            names = [e.name, *filter(None, [e.name_ja])]
            score = rerank_score(
                lexical_norm=0.0,
                semantic_score=sem_score,
                iou=distinctive_iou(query, names),
                geo=geo_decay(e.coord, near),
                prominence=prominence_prior(e.kind),
            )
            if passes_abstention_gate(
                query=query,
                kind=e.kind,
                names=names,
                lexical_norm=0.0,
                semantic_score=sem_score,
                score=score,
            ):
                scored_semantic.append((score, e))
        scored_semantic.sort(key=lambda item: item[0], reverse=True)
        for _, e in scored_semantic:
            page.append(_from_entry(e))

    if not page and failure is not None:
        raise failure
    result = page[:limit]
    # Cache local-complete or non-Photon pages; Photon queries already use photon._cache.
    if cache_key is not None and (not use_photon or len(local) >= MIN_LOCAL_HITS):
        _suggest_cache.set(cache_key, result)
    return result


def _address_suggestions(
    parsed: ParsedAddress,
    near: Coord,
    limit: int,
    *,
    include_lodging: bool,
    use_remote: bool,
) -> list[Suggestion]:

    if include_lodging:
        matched = match_lodging_by_address(parsed, load_lodging(), near, limit)
        if matched:
            return [from_place(p) for p in matched]
    if not use_remote:
        return []
    try:
        gsi_hits = search_gsi(parsed, limit)
    except UpstreamError as e:
        log.warning("gsi address lookup failed: %s", e)
        raise
    return [
        Suggestion(
            id=f"gsi:{h.title}",
            kind="place",
            name=h.title,
            name_ja=h.title,
            coord=h.coord,
            detail="Address",
            match=None,
            source="gsi",
        )
        for h in gsi_hits
    ]


def _photon_extra(query: str, limit: int, local: list[Suggestion]) -> list[Suggestion]:
    """Photon results to add when the lexical index comes up short; [] otherwise."""
    if len(local) >= MIN_LOCAL_HITS or len(query.strip()) < MIN_PHOTON_QUERY_LEN:
        return []
    try:
        remote = search_photon(query, limit, timeout_s=SUGGEST_PHOTON_TIMEOUT_S)
    except UpstreamError as e:
        log.warning("photon fallback failed: %s", e)
        if not local:
            raise
        return []
    return [
        s
        for s in map(from_place, remote)
        if in_hakuba(s.coord)
        and shares_distinctive_word(query, s.name)  # no confidently wrong hotels
        and fits_lodging_words(query, s.kind, [s.name])
        and not any(_close(s.coord, hit.coord) for hit in local)
    ]

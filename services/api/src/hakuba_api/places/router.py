from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query

from hakuba_api.common import MAX_QUERY_CHARS, parse_lat_lng
from hakuba_api.japan.search import resolve_japan, suggest_with_japan
from hakuba_api.places.lodging import MAX_BBOX_DEG, Place, lodging_in_bbox
from hakuba_api.places.photon import search_photon
from hakuba_api.places.query import (
    Category,
    is_google_maps_url,
    is_short_link,
    parse_google_maps_url,
    resolve_short_link,
)
from hakuba_api.places.suggest import Suggestion, from_place, resolve_place, suggest
from hakuba_api.routing.client import ValhallaClient
from hakuba_api.routing.router import get_valhalla

router = APIRouter(prefix="/api/places")

SearchText = Annotated[str, Query(max_length=MAX_QUERY_CHARS)]


@router.get("/search", response_model=list[Place], response_model_by_alias=True)
def search(q: SearchText, limit: Annotated[int, Query(ge=1, le=20)] = 10) -> list[Place]:
    if not q.strip():
        raise HTTPException(422, "q must not be empty")
    if is_google_maps_url(q):
        url = resolve_short_link(q) if is_short_link(q) else q
        place = parse_google_maps_url(url) if url else None
        return [place] if place else []
    return search_photon(q, limit)


@router.get("/suggest", response_model=list[Suggestion], response_model_by_alias=True)
def suggest_places(
    routing: Annotated[ValhallaClient, Depends(get_valhalla)],
    q: SearchText = "",
    near: Annotated[str, Query()] = "36.70,137.86",
    limit: Annotated[int, Query(ge=1, le=20)] = 8,
    category: Category | None = None,
    japan: bool = False,
) -> list[Suggestion]:
    """Search-as-you-type: a pasted Google Maps link, else the local index, else Photon.

    `category` (resorts, stops, food, stays, onsen: the UI chips) keeps only that kind of
    place; with an empty `q` it lists the nearest ones to `near`, on foot.
    `distanceKind` says when a distance is only a straight line. `japan` adds the ski resorts
    outside Hakuba Valley."""
    if not q.strip() and category is None:
        return []
    if is_google_maps_url(q):
        url = resolve_short_link(q) if is_short_link(q) else q
        place = parse_google_maps_url(url) if url else None
        return [from_place(place)] if place else []
    at = parse_lat_lng(near, "near")

    def hakuba(use_photon: bool) -> list[Suggestion]:
        return suggest(q, at, limit, None, use_photon, category, routing)

    return suggest_with_japan(q, at, limit, category, hakuba) if japan else hakuba(True)


@router.get("/resolve", response_model=Suggestion, response_model_by_alias=True)
def resolve(
    id: Annotated[str, Query(min_length=1, max_length=MAX_QUERY_CHARS)],
    at: Annotated[str | None, Query()] = None,
) -> Suggestion:
    """The place a search result's `id` names, for restoring a route link's place names.
    `at` ('lat,lng', the link's coordinate) lets an OpenStreetMap place resolve too."""
    place = resolve_japan(id) or resolve_place(id, parse_lat_lng(at, "at") if at else None)
    if place is None:
        raise HTTPException(404, "unknown place id")
    return place


@router.get("/lodging", response_model=list[Place], response_model_by_alias=True)
def lodging(bbox: str) -> list[Place]:
    """Lodging pins for the current map view, from the OSM snapshot (`south,west,north,east`)."""
    try:
        south, west, north, east = (float(x) for x in bbox.split(","))
    except ValueError:
        raise HTTPException(422, "bbox must be 'south,west,north,east'") from None
    if not (south < north and west < east):
        raise HTTPException(422, "bbox corners are inverted")
    if north - south > MAX_BBOX_DEG or east - west > MAX_BBOX_DEG:
        raise HTTPException(422, f"bbox larger than {MAX_BBOX_DEG} degrees; zoom in")
    return lodging_in_bbox(south, west, north, east)

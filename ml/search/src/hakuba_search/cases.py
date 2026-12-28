"""One place-search case against a page of results. No model is loaded here, so the promotion gate
and the evals share one definition of a hit."""

from typing import Any, Protocol

from hakuba_api.common import Coord
from hakuba_api.places import eval_search

EXPECT_M = 150  # the toleranceM of booking_eval.json and eval_dev.json


class Place(Protocol):
    id: str
    kind: str
    name: str
    name_ja: str | None
    detail: str | None
    coord: Coord


def matches(case: dict[str, Any], p: Place) -> bool:
    """Does one result satisfy a hard-set case (see the `about` text in the JSON)?"""
    if "id_prefix" in case:
        return any(p.id.startswith(x) for x in case["id_prefix"])
    if "detail_any" in case:
        return any(x in (p.detail or "") for x in case["detail_any"])
    if "expect" in case:
        return any(
            eval_search.distance_m(p.coord, (x[0], x[1])) <= EXPECT_M for x in case["expect"]
        )
    if "kind" in case:
        return p.kind == case["kind"]
    names = p.name + " " + (p.name_ja or "")
    return any(x in names for x in case["name_any"])


def hit_at(case: dict[str, Any], results: list[Place], k: int) -> bool:
    return any(matches(case, p) for p in results[:k])

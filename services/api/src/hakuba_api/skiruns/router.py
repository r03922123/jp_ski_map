from functools import cache

from fastapi import APIRouter, Response

from hakuba_api.catalog import STATIC_CACHE
from hakuba_api.common import data_dir
from hakuba_api.skiruns.models import SkiLines


@cache
def load_ski_lines() -> SkiLines:
    return SkiLines.model_validate_json((data_dir() / "ski_lines.json").read_bytes())


router = APIRouter(prefix="/api")


_ski_lines_json_cache: tuple[int, bytes] | None = None


def _ski_lines_json() -> bytes:
    global _ski_lines_json_cache
    lines = load_ski_lines()
    key = id(lines)
    if _ski_lines_json_cache is not None and _ski_lines_json_cache[0] == key:
        return _ski_lines_json_cache[1]
    data = lines.model_dump_json(by_alias=True).encode()
    _ski_lines_json_cache = (key, data)
    return data


@router.get("/ski-lines", response_model=SkiLines, response_model_by_alias=True)
def get_ski_lines() -> Response:
    """Every operating run and lift of the 10 resorts, as GeoJSON (SPEC-ski-runs)."""
    # the snapshot changes with a deploy: a refresh shows within the hour
    return Response(
        content=_ski_lines_json(),
        media_type="application/json",
        headers={"Cache-Control": STATIC_CACHE},
    )

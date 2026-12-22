"""One word for the snow surface, from what a resort or SURF&SNOW reports.

Only a report makes one: no report, or words not in the table, gives None and the app shows no
chip. The model never guesses one (SPEC-snow-conditions).
"""

from typing import Literal

Surface = Literal["powder", "groomed", "icy", "wet", "spring"]

_SURFACES: dict[str, Surface] = {
    # 粉雪
    "powder": "powder",
    "powder snow": "powder",
    "new snow": "powder",
    "dry snow": "powder",
    # 壓雪
    "groomed": "groomed",
    "packed powder": "groomed",
    "packed snow": "groomed",
    # 冰面
    "icy": "icy",
    "ice": "icy",
    "ice burn": "icy",
    # 濕雪
    "wet snow": "wet",
    "wet": "wet",
    "slush": "wet",
    # 春雪: grains that thawed and froze again
    "corn snow": "spring",
    "granular": "spring",
}


def surface_of(reported: str | None) -> Surface | None:
    words = " ".join((reported or "").lower().split())
    # hakubavalley.com publishes "Corn Snow Snow"
    return _SURFACES.get(words) or _SURFACES.get(words.removesuffix(" snow"))

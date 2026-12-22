"""External resort IDs for Weathernews Ski and SURF&SNOW and hakubavalley.com."""

from dataclasses import dataclass


@dataclass(frozen=True)
class ResortSourceIds:
    resort_id: str
    weathernews_spot_id: str
    surfsnow_id: str
    hakubavalley_slug: str
    has_jsg_en: bool = False


HAKUBA_SOURCES: tuple[ResortSourceIds, ...] = (
    ResortSourceIds("jigatake", "34888", "r0857", "jiigatake"),
    ResortSourceIds("kashimayari", "34851", "r0196", "kashimayari"),
    ResortSourceIds("sanosaka", "34850", "r0326", "sanosaka"),
    ResortSourceIds("goryu", "34811", "r0041", "goryu", has_jsg_en=True),
    ResortSourceIds("hakuba47", "34859", "r0061", "hakuba47"),
    ResortSourceIds("happo-one", "34810", "r0142", "happo", has_jsg_en=True),
    ResortSourceIds("iwatake", "34809", "r0143", "iwatake", has_jsg_en=True),
    ResortSourceIds("tsugaike", "34808", "r0144", "tsugaike"),
    ResortSourceIds("norikura", "34841", "r0010", "norikura"),
    ResortSourceIds("cortina", "34846", "r0033", "cortina", has_jsg_en=True),
)

SOURCES_BY_RESORT: dict[str, ResortSourceIds] = {s.resort_id: s for s in HAKUBA_SOURCES}

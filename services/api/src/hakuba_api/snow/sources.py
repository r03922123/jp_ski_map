"""External resort IDs for Weathernews Ski and SURF&SNOW (Hakuba Valley)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class ResortSourceIds:
    resort_id: str
    weathernews_spot_id: str
    surfsnow_id: str
    has_jsg_en: bool = False


HAKUBA_SOURCES: tuple[ResortSourceIds, ...] = (
    ResortSourceIds("jigatake", "34888", "r0857"),
    ResortSourceIds("kashimayari", "34851", "r0196"),
    ResortSourceIds("sanosaka", "34850", "r0326"),
    ResortSourceIds("goryu", "34811", "r0041", has_jsg_en=True),
    ResortSourceIds("hakuba47", "34859", "r0061"),
    ResortSourceIds("happo-one", "34810", "r0142", has_jsg_en=True),
    ResortSourceIds("iwatake", "34809", "r0143", has_jsg_en=True),
    ResortSourceIds("tsugaike", "34808", "r0144"),
    ResortSourceIds("norikura", "34841", "r0010"),
    ResortSourceIds("cortina", "34846", "r0033", has_jsg_en=True),
)

SOURCES_BY_RESORT: dict[str, ResortSourceIds] = {s.resort_id: s for s in HAKUBA_SOURCES}

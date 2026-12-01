"""External resort IDs for Weathernews Ski and SURF&SNOW (Hakuba Valley)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class ResortSourceIds:
    resort_id: str
    weathernews_spot_id: str
    surfsnow_id: str


HAKUBA_SOURCES: tuple[ResortSourceIds, ...] = (
    ResortSourceIds("jigatake", "34888", "r0857"),
    ResortSourceIds("kashimayari", "34851", "r0196"),
    ResortSourceIds("sanosaka", "34850", "r0326"),
    ResortSourceIds("goryu", "34811", "r0041"),
    ResortSourceIds("hakuba47", "34859", "r0061"),
    ResortSourceIds("happo-one", "34810", "r0142"),
    ResortSourceIds("iwatake", "34809", "r0143"),
    ResortSourceIds("tsugaike", "34808", "r0144"),
    ResortSourceIds("norikura", "34841", "r0010"),
    ResortSourceIds("cortina", "34846", "r0033"),
)

SOURCES_BY_RESORT: dict[str, ResortSourceIds] = {s.resort_id: s for s in HAKUBA_SOURCES}

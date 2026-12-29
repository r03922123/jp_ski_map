"""Six JST dates of snowfall facts. Only the scheduled job writes the release asset."""

import sys
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

import httpx
from pydantic import AwareDatetime, Field, TypeAdapter, ValidationError

from hakuba_api.common import JST, USER_AGENT, ApiModel, TtlCache, UpstreamError
from hakuba_api.snow.hakubavalley import MAX_NEW_SNOW_CM
from hakuba_api.snow.report import ResortSnow
from hakuba_api.snow.reported import HAKUBA_SOURCES, RESORT_REPORT

ASSET = "https://github.com/r03922123/jp_ski_map/releases/download/snow-daily-v1/history.json"
IDS = {s.resort_id for s in HAKUBA_SOURCES}


class DailySnow(ApiModel):
    resort_id: str
    cm: int = Field(ge=0, le=MAX_NEW_SNOW_CM)
    as_of: AwareDatetime
    source: Literal["hakubavalley"]


_history = TypeAdapter(list[DailySnow])
_cache = TtlCache[str, list[DailySnow]]("snow:history")


def clear_history_cache() -> None:
    _cache.clear()


def recent(rows: list[DailySnow], now: datetime) -> list[DailySnow]:
    """Keep the latest update per resort and local date. Never sum revisions."""
    today = now.astimezone(JST).date()
    first = today - timedelta(days=5)
    by_day = {
        (r.resort_id, r.as_of.astimezone(JST).date()): r
        for r in sorted(rows, key=lambda r: r.as_of)
        if r.resort_id in IDS
        and first <= r.as_of.astimezone(JST).date() <= today
        and r.as_of <= now
    }
    return list(by_day.values())


def collect(rows: list[ResortSnow], before: list[DailySnow], now: datetime) -> list[DailySnow]:
    additions = [
        DailySnow(
            source="hakubavalley",
            resort_id=r.resort_id,
            cm=int(r.new_snow_cm),
            as_of=r.new_snow_as_of,
        )
        for r in rows
        if r.new_snow_source == RESORT_REPORT
        and r.new_snow_cm is not None
        and r.new_snow_cm.is_integer()
        and r.new_snow_as_of.tzinfo is not None
        and r.new_snow_as_of.astimezone(JST).date() == now.astimezone(JST).date()
    ]
    return recent(before + additions, now)


def _download() -> list[DailySnow]:
    try:
        response = httpx.get(
            ASSET, headers={"User-Agent": USER_AGENT}, timeout=5, follow_redirects=True
        )
        response.raise_for_status()
        return _history.validate_json(response.content)
    except (httpx.HTTPError, ValidationError) as exc:
        raise UpstreamError("snow-history", type(exc).__name__) from exc


def past_reports(now: datetime) -> list[DailySnow]:
    today = now.astimezone(JST).date()
    return [
        row
        for row in recent(_cache.get_or_make(ASSET, _download), now)
        if row.as_of.astimezone(JST).date() < today
    ]


def main(path: Path) -> None:
    before = _history.validate_json(path.read_bytes()) if path.exists() else []
    response = httpx.get("https://jp-ski-map.vercel.app/api/snow/resorts", timeout=40)
    response.raise_for_status()
    rows = TypeAdapter(list[ResortSnow]).validate_json(response.content)
    if {r.resort_id for r in rows} != IDS:
        raise ValueError("Expected the Hakuba resort catalogue")
    kept = collect(rows, before, datetime.now(JST))
    print(f"Kept {len(kept)} daily readings")
    path.write_bytes(_history.dump_json(kept, by_alias=True))


if __name__ == "__main__":
    main(Path(sys.argv[1]))

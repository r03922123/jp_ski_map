"""The morning brief: every resort by reported new snow, and the day's Powder Pick (pure; no I/O).

The order is `rank`'s own `new_snow` sort. What differs is what goes in: only what a resort
reported today, never the model that `/api/rank` falls back to (SPEC-share-cards).
"""

from datetime import date, datetime
from typing import Literal

from hakuba_api.catalog.models import Resort
from hakuba_api.common.models import ApiModel
from hakuba_api.ranking.rank import Filters, RankInput, rank
from hakuba_api.routing.models import MatrixCell
from hakuba_api.snow.compute import JST
from hakuba_api.snow.conditions import ResortSnow, resort_snow
from hakuba_api.snow.models import SnowReport

# Fewer resorts than this share of them, and the most new snow may be at one still to report
QUORUM = 0.5


class Brief(ApiModel):
    day: date  # in Hakuba
    pick: str | None  # resort id
    no_pick: Literal["too_few_reports", "no_new_snow"] | None  # why `pick` is None
    reporting: int  # resorts that reported new snow today
    resorts: list[ResortSnow]  # ranked; reported values only, None where there is no report


def reported_today(report: SnowReport, day: date) -> SnowReport:
    """The report without the model's snow, and without new snow or lifts of another day."""

    def is_today(at: datetime | None) -> bool:
        return at is not None and at.astimezone(JST).date() == day

    new, depth = report.new_snow_cm, report.depth_cm
    fresh = new.reported is not None and is_today(new.as_of)
    return report.model_copy(
        update={
            "new_snow_cm": new.model_copy(
                update={
                    "reported": new.reported if fresh else None,
                    "past24h": None,
                    "past72h": None,
                }
            ),
            "depth_cm": depth
            if depth.source == "reported"
            else depth.model_copy(update={"base": None, "summit": None}),
            "lifts": report.lifts if report.lifts and is_today(report.lifts.as_of) else None,
        }
    )


def build_brief(resorts: list[Resort], snow: list[SnowReport], now: datetime) -> Brief:
    day = now.astimezone(JST).date()
    by_id = {r.id: r for r in resorts}
    reports = {s.resort_id: reported_today(s, day) for s in snow if s.resort_id in by_id}
    # from nowhere in particular: no walk time
    items = [
        RankInput(
            resort=r,
            walk=MatrixCell(id=r.access_points[0].id, duration_s=None, distance_m=None),
            snow=reports[r.id],
        )
        for r in resorts
        if r.id in reports
    ]
    ranked = rank(items, "new_snow", Filters(), tie="lifts_open")
    reporting = sum(r.sort_value is not None for r in ranked)
    no_pick: Literal["too_few_reports", "no_new_snow"] | None = None
    if reporting < max(1, len(resorts) * QUORUM):
        no_pick = "too_few_reports"
    elif not ranked[0].sort_value:
        no_pick = "no_new_snow"
    return Brief(
        day=day,
        pick=None if no_pick else ranked[0].resort_id,
        no_pick=no_pick,
        reporting=reporting,
        resorts=[resort_snow(reports[r.resort_id], by_id[r.resort_id]) for r in ranked],
    )

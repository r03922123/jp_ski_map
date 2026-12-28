"""Does production serve what the resort's page says? (SPEC-api-contract, "Cross-check")

    python -m hakuba_api.snow.crosscheck https://<production> state.json

Reads `/api/snow/resorts` and then each resort's page in one half-hour window, and compares depth,
new snow and lifts. Two readings a page update apart are not an error, so a difference counts only
when the same field differs again on the next run that can compare it. `state.json` carries that
from run to run. Exit 1 means someone must look; a mismatch still going on alerts only once.
"""

import json
import logging
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from pathlib import Path
from typing import Any

import httpx
from pydantic import BaseModel, Field

from hakuba_api.common import JST, USER_AGENT
from hakuba_api.snow.hakubavalley import fetch_page
from hakuba_api.snow.report import ResortSnow
from hakuba_api.snow.reported import (
    HAKUBA_SOURCES,
    RESORT_REPORT,
    ResortSourceIds,
    todays_lifts,
    todays_snowfall,
)
from hakuba_api.snow.router import slot_of

COMPARABLE_WITHIN = timedelta(minutes=90)  # between the two report times
NO_PASS_ALERT_AFTER = timedelta(hours=48)
NO_PASS_ALERT_EVERY = timedelta(hours=24)

log = logging.getLogger(__name__)


class Outcome(StrEnum):
    PASS = "PASS"
    INCONCLUSIVE = "INCONCLUSIVE"
    FAIL = "FAIL"


@dataclass(frozen=True)
class Seen:
    """One field as one side gives it."""

    value: str | None
    reported_at: datetime | None
    fetched_at: datetime


type Side = dict[str, Seen]  # by field


def why_not_comparable(served: Seen, page: Seen) -> str | None:
    if served.value is None and page.value is None:
        return "not reported"
    if served.value is None:
        return "on the page, not served"
    if page.value is None:
        return "served, not on the page"
    if slot_of(served.fetched_at) != slot_of(page.fetched_at):
        return "read in different windows"
    a, b = served.reported_at, page.reported_at
    if a is None or b is None:
        return "no report time"
    if a.astimezone(JST).date() != b.astimezone(JST).date():
        return "reports of different days"
    if abs(a - b) > COMPARABLE_WITHIN:
        return "reports over 90 minutes apart"
    return None


def newer_than_read(served: Seen, page: Seen) -> bool:
    """Production reads a page once per half hour, so it can't have a report stamped since."""
    return page.reported_at is not None and page.reported_at > slot_of(served.fetched_at)


class ResortState(BaseModel):
    last_pass: datetime  # or when we first looked
    last_no_pass_alert: datetime | None = None
    mismatched: set[str] = Field(default_factory=set)  # fields, once or more in a row
    alerted: set[str] = Field(default_factory=set)  # of those, the ones already told


class State(BaseModel):
    resorts: dict[str, ResortState] = Field(default_factory=dict)


@dataclass(frozen=True)
class Result:
    resort_id: str
    field: str
    outcome: Outcome
    reason: str


def compare(
    state: State, served: dict[str, Side], pages: dict[str, Side], now: datetime
) -> tuple[list[Result], list[str]]:
    """Every field's result, and what to alert about; `state` is brought up to date."""
    results: list[Result] = []
    alerts: list[str] = []
    for resort_id, page in pages.items():
        mine = state.resorts.setdefault(resort_id, ResortState(last_pass=now))
        for field, there in page.items():
            here = served.get(resort_id, {}).get(field, Seen(None, None, there.fetched_at))
            outcome, reason = Outcome.INCONCLUSIVE, why_not_comparable(here, there)
            if reason is None and here.value == there.value:
                outcome, reason = Outcome.PASS, "equal"
                mine.last_pass = now
                mine.mismatched.discard(field)
                mine.alerted.discard(field)
            elif reason is None and newer_than_read(here, there):
                reason = "the page changed after production read it"
            elif reason is None:
                differ = f"served {here.value}, the page says {there.value}"
                if field not in mine.mismatched:
                    mine.mismatched.add(field)
                    reason = "unconfirmed mismatch"
                    log.warning("%s %s: %s", resort_id, field, differ)
                else:
                    outcome, reason = Outcome.FAIL, "mismatch again"
                    if field not in mine.alerted:
                        mine.alerted.add(field)
                        alerts.append(f"{resort_id} {field}: {differ}, twice running")
            results.append(Result(resort_id, field, outcome, reason))
        told = mine.last_no_pass_alert
        if now - mine.last_pass > NO_PASS_ALERT_AFTER and (
            told is None or now - told >= NO_PASS_ALERT_EVERY
        ):
            mine.last_no_pass_alert = now
            alerts.append(f"{resort_id}: nothing has passed since {mine.last_pass:%d %b %H:%M}")
    return results, alerts


def summary(results: list[Result]) -> str:
    """Counts with their reasons."""
    counts = Counter((r.outcome, r.reason) for r in results)
    lines = [f"{o.value} {n}: {reason}" for (o, reason), n in counts.most_common()]
    return "\n".join([f"{len(results)} fields compared", *lines])


def _count(open_: int, total: int) -> str:
    return f"{open_}/{total}"


def served_side(rows: list[Any], fetched_at: datetime) -> dict[str, Side]:
    """Only what production says the resort reported; a model's value is no report."""
    out: dict[str, Side] = {}
    for snow in map(ResortSnow.model_validate, rows):
        depth = snow.reported_depth_cm if snow.source == RESORT_REPORT else None
        new = snow.new_snow_cm if snow.new_snow_source == RESORT_REPORT else None
        lifts = snow.lifts
        out[snow.resort_id] = {
            "reportedDepth": Seen(None if depth is None else str(depth), snow.as_of, fetched_at),
            "newSnow": Seen(None if new is None else f"{new:g}", snow.new_snow_as_of, fetched_at),
            "lifts": Seen(_count(lifts.open, lifts.total), lifts.as_of, fetched_at)
            if lifts
            else Seen(None, None, fetched_at),
        }
    return out


def page_side(src: ResortSourceIds, client: httpx.Client, now: datetime) -> Side:
    page = fetch_page(src.hakubavalley_slug, client, now)
    new = todays_snowfall(src, page.new_snow)
    depth, lifts = page.depth, todays_lifts(src, page.lifts)
    return {
        "reportedDepth": Seen(str(depth.depth_cm), depth.as_of, now)
        if depth
        else Seen(None, None, now),
        "newSnow": Seen(str(new.cm), new.as_of, now) if new else Seen(None, None, now),
        "lifts": Seen(_count(lifts.open, lifts.total), lifts.as_of, now)
        if lifts
        else Seen(None, None, now),
    }


def main(origin: str, state_file: Path) -> int:
    now = datetime.now(JST)
    state = State.model_validate_json(state_file.read_text()) if state_file.is_file() else State()
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client() as client, ThreadPoolExecutor(max_workers=4) as pool:
        answer = client.get(f"{origin.rstrip('/')}/api/snow/resorts", headers=headers, timeout=30)
        answer.raise_for_status()
        served = served_side(json.loads(answer.text), now)
        read = {
            s.resort_id: pool.submit(page_side, s, client, datetime.now(JST))
            for s in HAKUBA_SOURCES
        }
        pages = {resort_id: f.result() for resort_id, f in read.items()}
    results, alerts = compare(state, served, pages, now)
    state_file.write_text(state.model_dump_json(indent=2) + "\n")
    print(summary(results))
    for alert in alerts:
        print(f"::error::{alert}")
    return 1 if alerts else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], Path(sys.argv[2])))

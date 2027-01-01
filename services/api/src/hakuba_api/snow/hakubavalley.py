"""Resort-reported snow depth, new snow, snow surface and lift status from hakubavalley.com
(SPEC-snow-conditions).

One server-rendered page per resort. Its snow table has one row: the measuring point, the
weather, the depth and today's snowfall as the resort itself publishes them, under the time of
its last update. The page says where the snow was measured ("黒菱", "Top(1450)", "山麓") or
nothing at all; it never says "base depth" or "summit depth", so neither do we. A second
table lists every lift as OPEN, CLOSED, HOLD or STAND BY, under its own update time. Fixtures
recorded 2026-12-22 and 2026-12-26 (tests/fixtures/hakubavalley).
"""

import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from html.parser import HTMLParser
from typing import Literal, get_args

import httpx

from hakuba_api.common import JST, USER_AGENT

DETAIL_URL = "https://www.hakubavalley.com/en/weather_en/detail_{slug}_en/"
DEPTH_HEADER = "Snow Depth(cm)"
NEW_SNOW_HEADER = "today’s snowfall(cm)"  # noqa: RUF001 - the page's own apostrophe
SURFACE_HEADER = "Snow Condition"
LIFT_HEADER = "lift name"
MAX_DEPTH_CM = 900  # 999 is a common "no data" sentinel, and no resort here gets near it
MAX_NEW_SNOW_CM = 300  # in a day; above it a sentinel, not snow
# A resort that stopped updating (season over, page forgotten) no longer reports today's snow
MAX_AGE = timedelta(hours=72)
MAX_CLOCK_SKEW = timedelta(hours=1)

# HOLD and STAND BY are not running, and not closed for the day either (seen 2027-01-01 at
# Happo-One, Norikura and Cortina; the page has no legend for them)
type LiftWord = Literal["OPEN", "CLOSED", "HOLD", "STAND BY"]
_LIFT_WORDS: dict[str, LiftWord] = {w: w for w in get_args(LiftWord.__value__)}

_UPDATED = re.compile(r"detail_date[^>]*>\s*(\d{4}/\d{2}/\d{2} \d{2}:\d{2})\s*Update")


@dataclass(frozen=True)
class DepthReading:
    depth_cm: int
    at: str | None  # the measuring point as published; None when the page names none
    as_of: datetime  # when the resort updated it


@dataclass(frozen=True)
class NewSnowReading:
    new_snow_cm: int  # "today's snowfall": the resort's own day, not a rolling 24 h
    as_of: datetime


@dataclass(frozen=True)
class LiftReading:
    open: int
    total: int
    as_of: datetime
    rows: tuple[tuple[str, LiftWord], ...] = ()

    @property
    def closed(self) -> bool:
        """Every lift is CLOSED. None running with one on HOLD or STAND BY isn't that."""
        return not self.open and all(word == "CLOSED" for _, word in self.rows)


@dataclass(frozen=True)
class PageReading:
    """What one resort's page says; each part is None on its own when it says nothing."""

    depth: DepthReading | None
    surface: str | None  # as published: "Groomed", "Corn Snow Snow", "Icy"
    lifts: LiftReading | None
    new_snow: NewSnowReading | None = None
    snow_table_at: datetime | None = None
    readable: bool = True  # a dated snow table may legitimately contain no figures


class _Rows(HTMLParser):
    """The text of every table cell, row by row (empty cells kept, so columns line up)."""

    def __init__(self) -> None:
        super().__init__()
        self.rows: list[list[str]] = []
        self._in_cell = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "tr":
            self.rows.append([])
        elif tag in ("td", "th") and self.rows:
            self.rows[-1].append("")
            self._in_cell = True

    def handle_endtag(self, tag: str) -> None:
        if tag in ("td", "th"):
            self._in_cell = False

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self.rows[-1][-1] = " ".join(f"{self.rows[-1][-1]} {data}".split())


def _point(label: str) -> str | None:
    """A measuring point, or None for a blank label or the resort's own name."""
    if not label or "スキー場" in label or "Resort" in label:
        return None
    return label


def _table(html: str, header: str) -> tuple[datetime, list[list[str]]] | None:
    """The table with this header, and the update time above it."""
    header_at = html.find(header)
    if header_at < 0:
        return None
    # Each table has its own time. One without a time must not borrow the other table's
    # (Iwatake's page has neither), so look no further back than the previous table.
    start, end = html.rfind("<table", 0, header_at), html.find("</table>", header_at)
    if end < 0:  # cut off: a part of the lifts would pass for all of them
        return None
    updated = _UPDATED.findall(html[max(html.rfind("</table>", 0, start), 0) : header_at])
    if not updated:
        return None
    as_of = datetime.strptime(updated[-1], "%Y/%m/%d %H:%M").replace(tzinfo=JST)
    parser = _Rows()
    parser.feed(html[start:end])
    return as_of, parser.rows


def _snow_row(
    html: str, now: datetime, filled: str = DEPTH_HEADER
) -> tuple[datetime, dict[str, str]] | None:
    """A dated row containing the requested measurement or surface text."""
    table = _table(html, DEPTH_HEADER)
    if table is None or not -MAX_CLOCK_SKEW <= now - table[0] <= MAX_AGE:
        return None
    as_of, (header, *rows) = table
    if filled not in header:
        return None
    column = header.index(filled)
    for row in rows:
        if len(row) != len(header):
            continue
        cell = row[column]
        present = bool(cell.strip("-—– ")) if filled == SURFACE_HEADER else cell.isdecimal()
        if present:
            return as_of, dict(zip(header, row, strict=True)) | {"": row[0]}
    return None


def parse_detail(html: str, now: datetime) -> DepthReading | None:
    """The page's depth reading; None when it has none, is too old, or changed shape."""
    found = _snow_row(html, now)
    if found is None:
        return None
    as_of, row = found
    depth = int(row[DEPTH_HEADER])
    return DepthReading(depth, _point(row[""]), as_of) if depth <= MAX_DEPTH_CM else None


def parse_new_snow(html: str, now: datetime) -> NewSnowReading | None:
    """Today's snowfall, from today's update only: under yesterday's time it is yesterday's.

    A blank cell is no report. A published 0 is one, like the depth's.
    """
    found = _snow_row(html, now, NEW_SNOW_HEADER)
    if found is None or found[0].date() != now.astimezone(JST).date():
        return None
    as_of, row = found
    cm = int(row[NEW_SNOW_HEADER])
    return NewSnowReading(cm, as_of) if cm <= MAX_NEW_SNOW_CM else None


def parse_surface(html: str, now: datetime) -> str | None:
    """The page's words for the snow surface, or None."""
    found = _snow_row(html, now, SURFACE_HEADER)
    return found[1][SURFACE_HEADER] if found else None


def parse_lifts(html: str, now: datetime) -> LiftReading | None:
    """How many lifts run, from today's update only: yesterday's lifts say nothing now.

    A lift can have several rows, "Toomi Sky Four Lift" and "Toomi Sky Four Lift（Night Ski）";
    it is one lift, and open if any of them is. One on HOLD or STAND BY counts in the total only.
    """
    table = _table(html, LIFT_HEADER)
    if table is None:
        return None
    as_of, (_, *rows) = table
    if as_of.date() != now.astimezone(JST).date():
        return None
    is_open: dict[str, bool] = {}
    named: list[tuple[str, LiftWord]] = []
    for row in rows:
        word = _LIFT_WORDS.get(row[1]) if len(row) > 1 else None
        if word is None:
            return None  # a status we don't know: no count beats a wrong one
        name = row[0].split("（")[0].strip()
        if not name:
            continue
        is_open[name] = is_open.get(name, False) or word == "OPEN"
        named.append((row[0], word))
    if not is_open:
        return None
    return LiftReading(
        open=sum(is_open.values()),
        total=len(is_open),
        as_of=as_of,
        rows=tuple(named),
    )


def fetch_page(slug: str, client: httpx.Client, now: datetime) -> PageReading:
    """One resort's page; any failure is an empty reading, so the next source answers."""
    try:
        r = client.get(DETAIL_URL.format(slug=slug), headers={"User-Agent": USER_AGENT}, timeout=8)
        r.raise_for_status()
        table = _table(r.text, DEPTH_HEADER)
        return PageReading(
            parse_detail(r.text, now),
            parse_surface(r.text, now),
            parse_lifts(r.text, now),
            parse_new_snow(r.text, now),
            snow_table_at=table[0] if table else None,
            readable=table is not None,
        )
    except (httpx.HTTPError, ValueError):
        return PageReading(None, None, None, readable=False)

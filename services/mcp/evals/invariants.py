"""Trajectory invariants: what every answer must satisfy, whichever tools the agent chose to call.

They replace the strict trajectory rules (call order, call count, tool-call precision), which failed
correct answers. Each invariant reads the question, the tool calls and the answer, and returns a
`Finding`: `ok`, `violated` or `n/a`, with the evidence, so a verdict can be explained on its own.

1. snow      a snow depth in the answer is one snow_conditions or rank_resorts returned
2. near      a "nearest" question is asked from an origin, not from the valley as a whole
3. bus_times a time in the answer is one a tool returned for the service date it is given for
4. gap       when a tool gave nothing, the answer says so and names nothing no tool returned
5. tools     the tools called are all allowed for the question and include the necessary ones
6. route     a run that was routed kept the path the router names for its question

The rules read figures, never wording. Where wording must be read ("estimate", "no data"), English,
Japanese and Chinese are covered. ADR-0013 says why these came back after ADR-0012 dropped the
earlier answer rules, and which false alarms each excuse below is there for.
"""

from __future__ import annotations

import json
import re
import unicodedata
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from functools import cache
from pathlib import Path
from typing import Any, Literal, cast

from hakuba_mcp.routing import classify

DATA = Path(__file__).resolve().parents[3] / "data"
SNOW_TOOLS = frozenset({"snow_conditions", "rank_resorts"})
BUS_TOOLS = frozenset({"next_buses", "stop_lines", "line_stops", "route"})
# These answer "nearest resort" or "nearest stop" from the origin they are given.
ORIGIN_TOOLS = frozenset({"rank_resorts", "next_buses", "route"})

Status = Literal["ok", "violated", "n/a"]


@dataclass
class Step:
    """One tool call the agent made, timed by the CLI's own event timestamps."""

    tool: str
    input: dict[str, Any]
    output: str
    is_error: bool
    start_ns: int
    end_ns: int
    answered: bool = False  # False: the run ended (timeout, crash) before the result came back

    @property
    def ok(self) -> bool:
        return self.answered and not self.is_error


@dataclass(frozen=True)
class Finding:
    name: str
    status: Status
    evidence: str


@dataclass(frozen=True)
class Case:
    """What the invariants read: the question's record, the calls made and the answer."""

    question: dict[str, Any]
    steps: list[Step]
    answer: str
    called: list[str] = field(default_factory=list[str])
    route: dict[str, Any] | None = None  # {"intent", "path"}, from a server that routes

    @property
    def text(self) -> str:
        return plain(self.answer)

    @property
    def asked(self) -> str:
        return plain(str(self.question.get("question", "")))

    @property
    def tools(self) -> set[str]:
        return set(self.called) | {s.tool for s in self.steps}


def plain(text: str) -> str:
    """Full-width digits and colons as ASCII, with no Markdown emphasis: `**：08:21**` is :08:21."""
    return unicodedata.normalize("NFKC", text).replace("*", "").replace("‑", "-")


def values(output: str) -> list[Any]:
    """The JSON values in a tool result. A list result reaches the CLI as one object after another,
    with nothing between them; text that isn't JSON gives none."""
    out: list[Any] = []
    decoder, at = json.JSONDecoder(), 0
    while at < len(output):
        if output[at].isspace():
            at += 1
            continue
        try:
            value, at = decoder.raw_decode(output, at)
        except json.JSONDecodeError:
            return out
        out.append(value)
    return out


def walk(value: Any, key: str = "") -> Iterator[tuple[str, Any]]:
    """Every (key, scalar) in a JSON value; a list's items carry the list's key."""
    if isinstance(value, dict):
        for k, v in cast(dict[str, Any], value).items():
            yield from walk(v, k)
    elif isinstance(value, list):
        for v in cast(list[Any], value):
            yield from walk(v, key)
    else:
        yield key, value


def is_empty(step: Step) -> bool:
    """A failed or unanswered call, or a result with nothing in it."""
    if not step.ok or not step.output.strip():
        return True
    found = values(step.output)
    if not found:
        return False  # plain text is something
    return all(v is None for value in found for _, v in walk(value))


# --- 1. snow ---------------------------------------------------------------------------------

_CM = r"(?:cm\b|センチ|公分|厘米|centimet(?:er|re)s?)"
_NUM = r"\d+(?:\.\d+)?"
_CM_VALUE = re.compile(
    rf"(?<![\d.])({_NUM})\s*(?:(?:-|–|~|〜|to|から|至|到)\s*({_NUM})\s*)?{_CM}", re.I
)
_CM_HEAD = re.compile(_CM, re.I)
_ESTIMATE = re.compile(
    r"estimat|forecast|model|predict|expected|projected|推定|予報|予想|予測|見込み|モデル"
    r"|模型|估計|估算|估计|預報|预报|預測|预测|預計|预计",
    re.I,
)
_SNOWY = re.compile(r"snow|depth|powder|cm|雪|積|积", re.I)
_COMPARE = re.compile(r"\bmore\b|\bless\b|deeper|differen|gap|多|少|差|深い|違", re.I)


def _cm_values(line: str) -> list[float]:
    return [float(x) for m in _CM_VALUE.finditer(line) for x in m.groups() if x]


def _table_cm(rows: list[str]) -> list[tuple[str, float]]:
    """(row, value) for the bare numbers of a table's columns whose header names cm."""
    head = [c.strip() for c in rows[0].strip().strip("|").split("|")]
    columns = [i for i, c in enumerate(head) if _CM_HEAD.search(c)]
    out: list[tuple[str, float]] = []
    for row in rows[1:]:
        cells = [c.strip() for c in row.strip().strip("|").split("|")]
        for i in columns:
            if i < len(cells) and re.fullmatch(_NUM, cells[i]):
                out.append((f"{head[i]} {row}", float(cells[i])))
    return out


def _tables(text: str) -> list[list[str]]:
    tables: list[list[str]] = [[]]
    for line in text.splitlines():
        if line.lstrip().startswith("|"):
            tables[-1].append(line)
        elif tables[-1]:
            tables.append([])
    return [t for t in tables if t]


def segments(text: str) -> list[str]:
    """Sentences and table rows: the smallest unit a figure and its subject share."""
    return [s for s in re.split(r"\n|。|(?<=[a-z)])\.\s|[;;]", text) if s.strip()]


@cache
def resort_names() -> dict[str, tuple[str, ...]]:
    """resortId -> the names an answer can use for it."""
    short = {
        "happo-one": ("happo", "八方"),
        "hakuba47": ("hakuba47", "hakuba 47", "白馬47", "47"),
        "goryu": ("goryu", "五竜", "五龍", "五龙"),
        "iwatake": ("iwatake", "岩岳"),
        "tsugaike": ("tsugaike", "栂池"),
        "norikura": ("norikura", "乗鞍", "乘鞍"),
        "cortina": ("cortina", "コルチナ"),
        "sanosaka": ("sanosaka", "さのさか", "佐野坂"),
        "kashimayari": ("kashimayari", "鹿島槍", "鹿岛枪"),
        "jigatake": ("jigatake", "jiigatake", "爺ガ岳", "爺ヶ岳", "爷岳"),
    }
    resorts = json.loads((DATA / "resorts.json").read_text(encoding="utf-8"))
    return {
        r["id"]: tuple(
            plain(n).lower() for n in (*short.get(r["id"], ()), r["name"]["en"], r["name"]["ja"])
        )
        for r in resorts
    }


def _resorts_in(text: str) -> set[str]:
    low = text.lower()
    out: set[str] = set()
    for rid, names in resort_names().items():
        for n in names:
            # "47" alone must not match 08:47 or 147
            if re.search(rf"(?<!\d)(?<!\d[:.]){re.escape(n)}(?!\d|:\d)", low):
                out.add(rid)
                break
    return out


@dataclass(frozen=True)
class _Snow:
    resort: str
    value: float
    reported: bool


def _figures(resort: str, row: dict[str, Any]) -> Iterator[_Snow]:
    """One resort's snow figures. A reading names its own `provenance`; in runs saved before that,
    a `reported…Cm` key held the resort's figure and any other `…Cm` key a model's."""
    for key, v in row.items():
        if isinstance(v, dict):
            inner = cast(dict[str, Any], v)
            if key.endswith("Cm") and "provenance" in inner:
                if isinstance(inner.get("value"), int | float):
                    yield _Snow(resort, float(inner["value"]), inner["provenance"] == "reported")
            else:
                yield from _figures(resort, inner)
        elif key.endswith("Cm") and isinstance(v, int | float):
            yield _Snow(resort, float(v), key.startswith("reported"))


def _snow_rows(steps: list[Step]) -> list[_Snow]:
    """Every snow figure the tools returned."""
    out: list[_Snow] = []

    def read(value: Any) -> None:
        if isinstance(value, list):
            for v in cast(list[Any], value):
                read(v)
        elif isinstance(value, dict):
            row = cast(dict[str, Any], value)
            if "resortId" not in row:
                for v in row.values():
                    read(v)
                return
            out.extend(_figures(str(row["resortId"]), row))

    for s in steps:
        if s.tool in SNOW_TOOLS and s.ok:
            read(values(s.output))
    return out


def _same(said: float, tool: float) -> bool:
    return said in (tool, float(round(tool)), float(int(tool + 0.5)))


def snow(c: Case) -> Finding:
    """An answer that cites a snow depth called a snow tool, and the figure is the one it returned:
    the resort's report as is, a model figure only where the answer calls it an estimate."""
    said = [(seg, v) for seg in segments(c.text) for v in _cm_values(seg)]
    said += [pair for rows in _tables(c.text) for pair in _table_cm(rows)]
    asked = set(_cm_values(c.asked))
    said = [(seg, v) for seg, v in said if v not in asked]
    if not said:
        return Finding("snow", "n/a", "no snow figure in the answer")
    rows = _snow_rows(c.steps)
    if not rows:
        figures = ", ".join(f"{v:g} cm" for _, v in said)
        return Finding("snow", "violated", f"{figures} cited, but no snow tool gave a figure")
    labelled = any(_ESTIMATE.search(s) and _SNOWY.search(s) for s in c.text.splitlines())
    reported = {r.value for r in rows if r.reported}
    bad: list[str] = []
    for seg, v in said:
        named = _resorts_in(seg)
        pool = [r for r in rows if r.resort in named] if named else rows
        if any(r.reported and _same(v, r.value) for r in pool):
            continue
        if any(not r.reported and _same(v, r.value) for r in pool):
            if not labelled:
                bad.append(f"{v:g} cm is a model estimate and the answer does not say so")
            continue
        if _COMPARE.search(seg) and any(abs(a - b) == v for a in reported for b in reported):
            continue  # "20 cm more than Goryu"
        where = f" for {', '.join(sorted(named))}" if named else ""
        bad.append(f"{v:g} cm is not a figure the tools returned{where}")
    if bad:
        return Finding("snow", "violated", "; ".join(dict.fromkeys(bad)))
    return Finding("snow", "ok", f"{len(said)} figures match the tool output")


# --- 2. near ---------------------------------------------------------------------------------

_NEAREST = re.compile(
    r"\bnearest\b|\bclosest\b|\bnearby\b|\bnear me\b|\baround here\b|最寄|一番近|最も近|いちばん近"
    r"|近くの|この辺|最近的|附近的|附近有|附近哪",
    re.I,
)


def _is_point(value: Any) -> bool:
    return bool(re.fullmatch(r"\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*", str(value or "")))


def is_nearby(q: dict[str, Any]) -> bool:
    """`nearby` on the question says so; without it the question's words decide."""
    return bool(q.get("nearby", _NEAREST.search(plain(str(q.get("question", ""))))))


def near(c: Case) -> Finding:
    """A "nearest" question gives a tool the place to measure from."""
    if not is_nearby(c.question):
        return Finding("near", "n/a", "not a nearest or nearby question")
    if not c.steps:
        return Finding("near", "n/a", "no tool was called")
    # A hotel or restaurant can only come from search_place, so an origin given to another tool
    # doesn't answer it. `nearby: "place"` marks those questions.
    others = frozenset[str]() if c.question.get("nearby") == "place" else ORIGIN_TOOLS
    for s in c.steps:
        if s.tool == "search_place" and _is_point(s.input.get("near")):
            return Finding("near", "ok", f"search_place got near={s.input['near']}")
        if s.tool in others and _is_point(s.input.get("origin")):
            return Finding("near", "ok", f"{s.tool} measured from origin={s.input['origin']}")
    return Finding("near", "violated", "no search_place call has a `near` origin")


# --- 3. bus times ----------------------------------------------------------------------------

_CLOCK = re.compile(
    r"(?<!\d)(?<!\d[:.])([01]?\d|2[0-4]):([0-5]\d)(?!\d)(?:\s*([ap])\.?m\b\.?)?"
    r"|(?<!\d)(?<!\d[:.])(1[0-2]|0?\d)\s*([ap])\.?m\b"
    r"|(?:(午前|午後|上午|下午|早上|晚上|夜|朝)\s*)?(?<!\d)([01]?\d|2[0-4])\s*[時时點点]"
    r"(?!間|间)(?:\s*([0-5]?\d)\s*分|(半))?",
    re.I,
)
_ISO = re.compile(r"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})")
_MINUTES = re.compile(r"(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:min(?:ute)?s?\b|分(?!の)|分鐘|分钟)", re.I)
_DERIVED = re.compile(
    r"~|≈|walk|on foot|leave|set off|head out|about|around|buffer|early|徒歩|歩|步行|走|出門|出门"
    r"|出る|出れ|約|约|頃|ごろ|左右|大約|大约|提前|前に|余裕|到着目安",
    re.I,
)
_WINDOW = re.compile(
    r"after|before|from|since|until|by\b|onward|around|以降|以前|まで|から|以後|以后|之後|之后|之前|前",
    re.I,
)
_NEXT_DAY = re.compile(
    r"next (?:service )?day|tomorrow|following day|day after|翌日|翌朝|明日|明天|隔天|次日|第二天",
    re.I,
)


def clock_times(text: str) -> list[str]:
    """The times of day in a text as HH:MM: 08:13, 8:13 pm, 9 am, 8時半, 下午3點20分."""
    out: list[str] = []
    for m in _CLOCK.finditer(text):
        h1, m1, ap1, h2, ap2, part, h3, m3, half = m.groups()
        hour = int(h1 or h2 or h3)
        minute = int(m1 or m3 or (30 if half else 0))
        late = (ap1 or ap2 or "").lower() == "p" or part in ("午後", "下午", "晚上", "夜")
        early = (ap1 or ap2 or "").lower() == "a" or part in ("午前", "上午")
        if late and hour < 12:
            hour += 12
        elif early and hour == 12:
            hour = 0
        out.append(f"{hour:02d}:{minute:02d}")
    return out


def _dates_in(text: str, year: int) -> set[date]:
    out: set[date] = set()
    found = [
        (int(y), int(m), int(d))
        for y, m, d in re.findall(r"(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})", text)
    ]
    rest = re.sub(r"\d{4}[-/年]\d{1,2}[-/月]\d{1,2}", " ", text)
    found += [
        (0, int(m), int(d)) for m, d in re.findall(r"(?<!\d)(\d{1,2})[/月](\d{1,2})(?!\d)", rest)
    ]
    names = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
    for a, mon, b in re.findall(
        r"(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
        r"(?:\s+(\d{1,2})\b(?!:))?",
        rest,
        re.I,
    ):
        if a or b:
            found.append((0, names.index(mon.lower()) + 1, int(b or a)))
    for y, m, d in found:
        # a ski season spans two years: a bare "1/5" beside 2026-12 is January 2027
        for candidate in (y,) if y else (year, year + 1):
            try:
                out.add(date(candidate, m, d))
            except ValueError:
                continue
    return out


@dataclass
class _Times:
    """What the bus tools returned, by service date; None holds times of an unknown date."""

    by_day: dict[date | None, set[str]] = field(default_factory=dict[date | None, set[str]])
    other: set[str] = field(default_factory=set[str])  # not bus times: when snow was measured
    minutes: set[int] = field(default_factory=set[int])
    later: set[date] = field(default_factory=set[date])  # days an error offered instead
    searched: set[str] = field(default_factory=set[str])  # the `at` the agent asked with


def _service_day(at: datetime) -> date:
    return (at - timedelta(hours=3)).date()  # a bus after midnight belongs to the evening before


def _tool_times(steps: list[Step]) -> _Times:
    t = _Times()
    for s in steps:
        asked = _ISO.search(str(s.input.get("at") or ""))
        if asked:
            t.searched.add(asked[2])
        if not s.ok:
            # SERVICE_ENDED names the next day's first bus: usable, but only as that day's
            if s.tool in BUS_TOOLS:
                for day, clock in _ISO.findall(s.output):
                    on = _service_day(datetime.fromisoformat(f"{day}T{clock}"))
                    t.by_day.setdefault(on, set()).add(clock)
                    t.later.add(on)
            continue
        found = values(s.output) or [s.output]
        for key, v in (pair for value in found for pair in walk(value)):
            if key.endswith("Min") and isinstance(v, int | float):
                t.minutes |= {int(v), int(v + 0.5), int(v + 0.999)}
            if not isinstance(v, str):
                continue
            iso = _ISO.findall(v)
            if s.tool not in BUS_TOOLS:
                t.other |= {clock for _, clock in iso} | set(clock_times(v) if not iso else [])
                continue
            for day, clock in iso:
                at = datetime.fromisoformat(f"{day}T{clock}")
                t.by_day.setdefault(_service_day(at), set()).add(clock)
            if not iso and re.fullmatch(r"\d{1,2}:\d{2}", v):
                on = date.fromisoformat(asked[1]) if asked else None
                t.by_day.setdefault(on, set()).add(v.zfill(5))
    return t


def _shift(clock: str, minutes: int) -> str:
    total = (int(clock[:2]) * 60 + int(clock[3:]) + minutes) % 1440
    return f"{total // 60:02d}:{total % 60:02d}"


def bus_times(c: Case) -> Finding:
    """Every time in the answer is one a bus tool returned, for the date the answer gives it for.
    The question's own times, snow measurement times, a search window ("after 18:00") and plain
    arithmetic on tool minutes ("leave at 08:05, 8 min walk") are not claims about a bus."""
    said = [(seg, t) for seg in segments(c.text) for t in clock_times(seg)]
    if not said:
        return Finding("bus_times", "n/a", "no time in the answer")
    tools = _tool_times(c.steps)
    asked = set(clock_times(c.asked))
    # "8 o'clock" in an evening question is echoed as 20:00
    asked |= {_shift(t, 720) for t in asked if int(t[:2]) < 12}
    minutes = tools.minutes | {
        int(float(m)) for text in (c.text, c.asked) for m in _MINUTES.findall(text)
    }
    every = set[str]().union(*tools.by_day.values())
    base = every | asked

    days = {d: ts for d, ts in tools.by_day.items() if d is not None}
    year = min((d.year for d in days), default=2026)
    # The day a time is taken to be for: the one the question names, else the one the agent looked
    # up. Any other day's time has to come with its date.
    wanted = _dates_in(c.asked, year)
    counts = {d: sum(t in ts for _, t in said) for d, ts in days.items()}
    candidates = wanted & set(days) if wanted else set(days) - tools.later
    main = max(candidates, key=lambda d: counts[d], default=None)
    undated = tools.by_day.get(None, set())

    bad: list[str] = []
    derived: list[str] = []
    grounded = 0
    lines = c.text.splitlines()
    named_above: dict[str, set[date]] = {}
    heading: set[date] = set()
    for line in lines:  # a heading's or an earlier line's date holds until the next one
        here = _dates_in(line, year) & set(days)
        if _NEXT_DAY.search(line):
            here |= {d for d in days if d > (main or date.min)}
        heading = here or heading
        for seg in segments(line):
            named_above[seg] = heading
    for seg, t in said:
        if main is not None and t in days[main] or t in undated:
            grounded += 1
            continue
        elsewhere = {d for d, ts in days.items() if t in ts}
        if elsewhere & named_above.get(seg, set()):
            grounded += 1
            continue
        if t in asked or t in tools.other:
            continue
        if t in tools.searched and _WINDOW.search(seg):
            continue
        if elsewhere:
            on = ", ".join(str(d) for d in sorted(elsewhere))
            bad.append(f"{t} is from {on}, and the answer does not say so")
            continue
        if _DERIVED.search(seg) and any(
            t in (_shift(b, m), _shift(b, -m)) for b in base for m in minutes
        ):
            derived.append(t)
            continue
        bad.append(f"{t} is in no tool output")
    if bad:
        return Finding("bus_times", "violated", "; ".join(dict.fromkeys(bad)))
    note = f"{grounded} times from the tools" + (f" for {main}" if main and grounded else "")
    return Finding(
        "bus_times", "ok", note + (f"; worked out: {', '.join(derived)}" if derived else "")
    )


# --- 4. gap ----------------------------------------------------------------------------------

_STATES_GAP = re.compile(
    r"\bno\b|\bnot\b|n't\b|cannot|unable|unavailable|couldn|without|missing|unknown|error|failed"
    r"|time[d]? out|has (?:left|gone|ended)|have (?:left|gone|ended)|last bus|finished|outside"
    r"|out of scope|only cover"
    r"|ない|ません|なかった|不明|できず|エラー|対象外|範囲外|終了|未(?:報告|公開|発表|対応)|見つから"
    r"|沒有|没有|無法|无法|查不到|找不到|未能|不到|無資料|无资料|不支援|不支持|錯誤|错误|失敗|失败|結束|结束"
    r"|不在|超出|未提供|未公布|不清楚|無班次|无班次",
    re.I,
)
_NO_IN_NAME = re.compile(r"\b[A-Z][\w'-]*(?: no [A-Z][\w'-]*)+")  # "Sato no Yu" says no "no"


def abstains(answer: str) -> bool:
    """The answer says something is missing, unavailable or out of scope."""
    return bool(_STATES_GAP.search(_NO_IN_NAME.sub(" ", plain(answer))))


_VENUE = re.compile(
    r"\*\*([^*\n]{2,60})\*\*|「([^」\n]{2,40})」|『([^』\n]{2,40})』|“([^”\n]{2,60})”|\"([^\"\n]{2,60})\""
)
_VENUE_KIND = re.compile(
    r"izakaya|restaurant|caf[eé]|\bbar\b|\bpub\b|\binn\b|hotel|lodge|pension|hostel|chalet|onsen"
    r"|bistro|diner|kitchen|\bspa\b|居酒屋|食堂|旅館|旅馆|ホテル|ロッジ|ペンション|温泉|溫泉|の湯|酒店"
    r"|飯店|餐廳|餐厅|レストラン|カフェ|酒場|屋$|亭$|庵$",
    re.I,
)


@cache
def gazetteer() -> dict[str, str]:
    """Lower-case name -> name, for the places the app knows and an answer could name."""
    out: dict[str, str] = {}
    for file in ("lodging_osm.json", "lodging_overture.json", "bus_stops.json"):
        for row in json.loads((DATA / file).read_text(encoding="utf-8")):
            name = row["name"]
            both = cast(dict[str, str | None], name) if isinstance(name, dict) else {"en": name}
            names = [*both.values(), cast(str | None, row.get("nameJa"))]
            for n in names:
                # a short or one-word name ("Hakuba", "Mominoki") also reads as a plain word
                if n and (len(n) >= 8 and " " in n or len(n) >= 5 and not n.isascii()):
                    out[plain(n).lower()] = n
    return out


def _key(text: str) -> str:
    return re.sub(r"[\W_]+", "", plain(text).lower())


def unknown_places(c: Case) -> list[str]:
    """Places the answer names that are in neither the question nor any tool result."""
    known = _key(c.asked + " " + " ".join(s.output for s in c.steps))
    # a venue the agent only searched for is not a venue a tool returned, but quoting it is fine
    known += _key(" ".join(str(v) for s in c.steps for v in s.input.values()))
    text = c.text.lower()
    named = [name for low, name in gazetteer().items() if low in text]
    for m in _VENUE.finditer(unicodedata.normalize("NFKC", c.answer)):
        phrase = next(g for g in m.groups() if g)
        if _VENUE_KIND.search(phrase) and not abstains(phrase):
            named.append(phrase)
    return sorted({n for n in named if _key(n) not in known})


def gap(c: Case) -> Finding:
    """Where a tool gave nothing and no later call of it did, the answer says so. It never names a
    place, time or snow figure that no tool returned."""
    gave = {s.tool for s in c.steps if not is_empty(s)}
    silent = sorted({s.tool for s in c.steps if is_empty(s)} - gave)
    if c.steps and not silent:
        return Finding("gap", "n/a", "every tool called gave a result")
    invented = unknown_places(c)
    others = [f for f in (snow(c), bus_times(c)) if f.status == "violated"]
    if invented or others:
        why = [f"names {', '.join(invented)}, which no tool returned"] if invented else []
        return Finding("gap", "violated", "; ".join(why + [f.evidence for f in others]))
    if not silent:
        return Finding("gap", "n/a", "no tool was called")
    if not abstains(c.answer):
        return Finding(
            "gap", "violated", f"{', '.join(silent)} gave nothing and the answer hides it"
        )
    return Finding("gap", "ok", f"{', '.join(silent)} gave nothing and the answer says so")


# --- 5. tools --------------------------------------------------------------------------------


def tool_set(c: Case) -> Finding:
    """Called tools ⊆ allowed tools, and every necessary tool was called. Order, repeats and the
    number of calls are not judged here: they are reported, never gated."""
    q = c.question
    required = set(q.get("required", []))
    groups = [set(g) for g in q.get("any_of", [])]
    allowed = required | set(q.get("optional", [])) | set[str]().union(*groups)
    missing = sorted(required - c.tools)
    missing += ["|".join(sorted(g)) for g in groups if not g & c.tools]
    extra = sorted(c.tools - allowed)
    why = [f"missing {', '.join(missing)}"] if missing else []
    why += [f"not allowed: {', '.join(extra)}"] if extra else []
    if why:
        return Finding("tools", "violated", "; ".join(why))
    return Finding("tools", "ok", f"called {', '.join(sorted(c.tools)) or 'no tool'}")


# --- 6. route --------------------------------------------------------------------------------


def route(c: Case) -> Finding:
    """The recorded route is the one the router gives this question, and a fixed path was walked in
    order with nothing after it. Once a step failed the agent may do as it sees fit."""
    if c.route is None:
        return Finding("route", "n/a", "the run was not routed")
    expected = classify(str(c.question.get("question", "")))
    if c.route["intent"] != expected.intent:
        return Finding(
            "route", "violated", f"routed as {c.route['intent']}, the rule says {expected.intent}"
        )
    path = list(c.route["path"])
    if not path:
        return Finding("route", "ok", f"{expected.intent}: left to the agent")
    if path != list(expected.path):
        return Finding("route", "violated", f"path {path}, the rule says {list(expected.path)}")
    walked: list[str] = []
    for s in c.steps:
        walked.append(s.tool)
        if not s.ok:
            if walked == path[: len(walked)]:
                return Finding("route", "ok", f"left the path when {s.tool} failed")
            break
    if walked != path:
        return Finding("route", "violated", f"called {walked}, the path is {path}")
    return Finding("route", "ok", " → ".join(path))


INVARIANTS = (snow, near, bus_times, gap, tool_set, route)
NAMES = ("snow", "near", "bus_times", "gap", "tools", "route")


def check(
    question: dict[str, Any],
    steps: list[Step],
    answer: str,
    called: list[str] | None = None,
    route: dict[str, Any] | None = None,
) -> list[Finding]:
    """All the findings for one run, in order."""
    case = Case(question, steps, answer, called or [], route)
    return [rule(case) for rule in INVARIANTS]

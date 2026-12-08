"""Check the held-out questions (SPEC-agent-tools, Eval v5). From services/mcp:

    uv run python evals/check_heldout.py           # format and leakage; no network
    HAKUBA_API_URL=<API URL> uv run python evals/check_heldout.py --live

`--live` also replays each question's `reference` tool calls, to find labels the data has outgrown
(a new timetable, a price change). It runs no model.
"""

import argparse
import sys
from typing import Any, cast

from run_eval import HERE, load_questions

from hakuba_mcp import server

HELDOUT = HERE / "trip_questions_heldout.json"
TOOLS = {
    "search_place": server.search_place,
    "rank_resorts": server.rank_resorts,
    "next_buses": server.next_buses,
    "route": server.route,
    "snow_conditions": server.snow_conditions,
}
FIELDS = {
    "id", "lang", "question", "required", "optional", "must", "check", "regex_why", "positive",
    "negatives", "source", "capability", "scenario", "reference",
}  # fmt: skip
MAX_SIMILARITY = 0.5
MINUTES = {"walkMin", "durationMin"}  # routed, so they can move a little
TOLERANCE_MIN = 1


def _trigrams(text: str) -> set[str]:
    t = "".join(text.casefold().split())
    return {t[i : i + 3] for i in range(len(t) - 2)}


def similarity(a: str, b: str) -> float:
    """Jaccard similarity of character trigrams, which needs no word splitting in zh or ja."""
    x, y = _trigrams(a), _trigrams(b)
    return len(x & y) / len(x | y) if x | y else 0.0


def leaks(heldout: list[dict[str, Any]], dev: list[dict[str, Any]]) -> list[str]:
    out: list[str] = []
    seen = list(dev)
    for q in heldout:
        for other in seen:
            if similarity(q["question"], other["question"]) >= MAX_SIMILARITY:
                out.append(f"{q['id']}: nearly the same text as {other['id']}")
            if q["scenario"] and q["scenario"] == other.get("scenario"):
                out.append(f"{q['id']}: same scenario as {other['id']}")
        seen.append(q)
    return out


# The dev questions carry no `scenario`, so the dated ones are listed here: their
# (origin, destination, date), in the held-out set's spelling
DEV_SCENARIOS = [
    ["jr-hakuba", "happo-one", "2026-12-26"],
    ["jr-hakuba", "happo-one", "2026-12-20"],
    ["jr-hakuba", "happo-one", "2027-01-15"],
    ["hakuba-tokyu", "happo-one", "2027-01-15"],
    ["jr-hakuba", "happo-one", "2026-12-05"],
    ["jr-hakuba", "cortina", "2027-01-15"],
    ["jr-hakuba", "tsugaike", "2027-01-15"],
    ["jr-shinano-omachi", "kashimayari", "2027-01-20"],
    ["jr-hakuba", "goryu", "2027-02-10"],
    ["jr-hakuba", "happo-one", "2027-04-10"],
    ["hakuba-highland", "sanosaka", "2027-01-15"],
    ["jr-hakuba", "happo-one", "2026-12-13"],
    ["hakuba-tokyu", "tsugaike", "2027-01-15"],
    ["jr-kamishiro", "goryu", "2027-01-20"],
    ["jr-hakuba", "iwatake", "2027-02-10"],
    ["gakuto-villas", "iwatake", "2027-01-15"],
    ["jr-hakuba", "hotel-hakuba", "walk"],
    ["jr-hakuba", "cortina", "walk"],
    ["echoland", "happo-one", "walk"],
    ["happo-one", "jr-hakuba", "2027-01-15"],
    ["jr-kamishiro", "goryu", "walk"],
]


def problems(heldout: list[dict[str, Any]], dev: list[dict[str, Any]]) -> list[str]:
    out: list[str] = []
    for q in heldout:
        if missing := FIELDS - q.keys():
            out.append(f"{q.get('id')}: missing {sorted(missing)}")
            continue
        if q["scenario"] in DEV_SCENARIOS:
            out.append(f"{q['id']}: scenario is in the dev set")
        if unknown := {r["tool"] for r in q["reference"]} - TOOLS.keys():
            out.append(f"{q['id']}: unknown reference tools {sorted(unknown)}")
        if q["required"] and not q["reference"]:
            out.append(f"{q['id']}: needs tools but stores no reference call")
    return out or leaks(heldout, dev)


def matches(expected: Any, actual: Any, key: str = "") -> bool:
    """Does a tool result contain what the label pins? Dicts may hold more keys, and lists more
    entries after the pinned ones. A list of resorts is looked up by id when the label is a dict,
    so it can pin one resort of many. `<number>` is any number: live snow."""
    if expected == "<number>":
        return isinstance(actual, int | float)
    if isinstance(expected, dict):
        if isinstance(actual, list):
            rows = cast(list[dict[str, Any]], actual)
            actual = {r["resortId"]: r for r in rows}
        if not isinstance(actual, dict):
            return False
        want, got = cast(dict[str, Any], expected), cast(dict[str, Any], actual)
        return all(k in got and matches(v, got[k], k) for k, v in want.items())
    if isinstance(expected, list):
        if not isinstance(actual, list):
            return False
        wants, gots = cast(list[Any], expected), cast(list[Any], actual)
        return len(gots) >= len(wants) and all(
            matches(a, b) for a, b in zip(wants, gots[: len(wants)], strict=True)
        )
    if key in MINUTES and expected is not None and actual is not None:
        return abs(expected - actual) <= TOLERANCE_MIN
    return expected == actual


def holds(ref: dict[str, Any], result: Any) -> bool:
    """Is a reference call's label still true? `count` and `absent` pin what must not be there,
    for a label such as "the only resort" that a new row would make wrong."""
    if "count" in ref and len(result) != ref["count"]:
        return False
    if "absent" in ref and {r["resortId"] for r in result["resorts"]} & set(ref["absent"]):
        return False
    return matches(ref["expect"], result)


def drift(heldout: list[dict[str, Any]]) -> list[str]:
    out: list[str] = []
    for q in heldout:
        for ref in q["reference"]:
            call = f"{q['id']}: {ref['tool']}({ref['args']})"
            try:
                result = TOOLS[ref["tool"]](**ref["args"])
            except Exception as e:  # a replay that fails is a finding, not a crash
                out.append(f"{call} failed: {e}")
                continue
            if not holds(ref, result):
                out.append(f"{call}\n  label {ref['expect']}\n  now   {result}")
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="replay the reference tool calls")
    args = parser.parse_args()
    heldout = load_questions(HELDOUT)
    found = problems(heldout, load_questions(HERE / "trip_questions.json"))
    if args.live:
        found += drift(heldout)
    print("\n".join(found) or f"{len(heldout)} questions, no problems")
    sys.exit(bool(found))


if __name__ == "__main__":
    main()

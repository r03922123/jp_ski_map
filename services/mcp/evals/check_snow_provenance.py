"""Do the snow tools give the resorts' own figures? Live, opt-in; never in CI.

    HAKUBA_API_URL=<API URL> uv run python evals/check_snow_provenance.py

Calls snow_conditions and compares each depth and new snow with the resort's page on
hakubavalley.com. The page is read here with a parser of its own, so a mistake in the API's parser
can't agree with itself. Exit 1 when fewer than MIN_REPORTING of the 10 resorts show a reported
depth, or a figure differs from the page although both carry the same update time.
"""

import re
import sys
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from typing import Any

import httpx

from hakuba_mcp.server import snow_conditions

MIN_REPORTING = 9
PAGE = "https://www.hakubavalley.com/en/weather_en/detail_{}_en/"
SLUGS = {"jigatake": "jiigatake", "happo-one": "happo"}  # the others are the resort id
_CELL = re.compile(r"<t[dh][^>]*>(.*?)</t[dh]>", re.S)
_STAMP = re.compile(r"(\d{4})/(\d{2})/(\d{2}) (\d{2}:\d{2})\s*Update")


def page_figures(html: str) -> tuple[str | None, int | None, int | None]:
    """(update time, depth, today's snowfall) of the page's snow table."""
    head = html.find("Snow Depth")
    if head < 0:
        return None, None, None
    start, end = html.rfind("<table", 0, head), html.find("</table>", head)
    stamps = _STAMP.findall(html[:start])
    rows = [
        [" ".join(re.sub(r"<[^>]+>", " ", unescape(c)).split()) for c in _CELL.findall(row)]
        for row in html[start:end].split("<tr")
    ]
    rows = [r for r in rows if r]
    columns = [
        next((i for i, c in enumerate(rows[0]) if word in c.lower()), -1)
        for word in ("snow depth", "snowfall")
    ]

    def figure(column: int) -> int | None:
        cells = [r[column] for r in rows[1:] if 0 <= column < len(r)]
        return next((int(c) for c in cells if c.isdecimal()), None)

    at = "{}-{}-{}T{}".format(*stamps[-1]) if stamps else None
    return at, figure(columns[0]), figure(columns[1])


def compare(served: dict[str, Any], page: tuple[str | None, int | None, int | None]) -> list[str]:
    """What differs. A reading from another update of the page can't be compared."""
    at, depth, new = page
    return [
        f"{served['resortId']} {name}: served {reading['value']}, the page says {there}"
        for name, there in (("depthCm", depth), ("newSnowCm", new))
        if (reading := served[name])["value"] is not None
        and reading["asOf"] == at
        and reading["value"] != there
    ]


def main() -> None:
    served = snow_conditions()
    with httpx.Client(timeout=30) as client, ThreadPoolExecutor(4) as pool:

        def read(resort: str) -> tuple[str | None, int | None, int | None]:
            r = client.get(PAGE.format(SLUGS.get(resort, resort)))
            r.raise_for_status()
            return page_figures(r.text)

        pages = dict(
            zip(
                (s["resortId"] for s in served),
                pool.map(read, (s["resortId"] for s in served)),
                strict=True,
            )
        )
    differ = [d for s in served for d in compare(s, pages[s["resortId"]])]
    same = sum(s["depthCm"]["asOf"] == pages[s["resortId"]][0] for s in served)
    for s in served:
        d, n = s["depthCm"], s["newSnowCm"]
        print(f"{s['resortId']}: {d['value']} / {n['value']} at {d['asOf']}, page", end=" ")
        print(pages[s["resortId"]])
    reporting = sum(s["depthCm"]["value"] is not None for s in served)
    print(f"{reporting}/10 report a depth; {same} on the page's own update; {len(differ)} differ")
    print("\n".join(differ))
    sys.exit(bool(differ) or reporting < MIN_REPORTING)


if __name__ == "__main__":
    main()

"""SURF&SNOW HTML parser for resort-reported snow quality."""

import re

import httpx

from hakuba_api.common.upstream import USER_AGENT

SURFSNOW_SPOT_URL = "https://surfsnow.jp/guide/htm/{surfsnow_id}s.htm"

_SNOW_QUALITY_RE = re.compile(r"<td[^>]*>((?:(?!<td).)*?)<h3>雪質</h3>", re.DOTALL)
_TAG_RE = re.compile(r"<[^>]+>")


def parse_snow_quality(html: str) -> str | None:
    """Extract resort-reported snow quality (e.g. 'パウダースノー') from a SURF&SNOW page."""
    match = _SNOW_QUALITY_RE.search(html)
    if not match:
        return None
    text = _TAG_RE.sub("", match.group(1))
    cleaned = "".join(text.split())
    if not cleaned or cleaned in {"-", "--", "---"}:
        return None
    return cleaned


def fetch_snow_quality(surfsnow_id: str, client: httpx.Client) -> str | None:
    """Fetch snow quality for one resort; returns None on HTTP or parse failure."""
    url = SURFSNOW_SPOT_URL.format(surfsnow_id=surfsnow_id)
    try:
        response = client.get(url, headers={"User-Agent": USER_AGENT}, timeout=10)
        response.raise_for_status()
    except httpx.HTTPError:
        return None
    return parse_snow_quality(response.text)

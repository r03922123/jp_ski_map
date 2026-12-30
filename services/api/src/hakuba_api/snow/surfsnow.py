"""SURF&SNOW / Japan Ski Guide HTML parser for resort-reported snow quality."""

import re
from datetime import datetime
from html import unescape

import httpx

from hakuba_api.common import JST, USER_AGENT
from hakuba_api.snow.models import SurfaceReport

SURFSNOW_REPORT = "Reported (SURF&SNOW)"
JSG_REPORT = "Reported (Japan Ski Guide)"

SURFSNOW_SPOT_URL = "https://surfsnow.jp/guide/htm/{surfsnow_id}s.htm"
JSG_EN_SPOT_URL = "https://japan-skiguide.com/guide/htm/{surfsnow_id}ens.htm"

_SNOW_QUALITY_JA_RE = re.compile(r"<td[^>]*>((?:(?!<td).)*?)<h3>雪質</h3>", re.DOTALL)
_SNOW_QUALITY_EN_RE = re.compile(r"<td[^>]*>((?:(?!<td).)*?)<h3>Snow Quality</h3>", re.DOTALL)
_TAG_RE = re.compile(r"<[^>]+>")

SNOW_QUALITY_EN: dict[str, str] = {
    "パウダースノー": "Powder",
    "パウダー": "Powder",
    "新雪": "New Snow",
    "粉雪": "Dry Snow",
    "乾雪": "Dry Snow",
    "圧雪": "Groomed",
    "湿雪": "Wet Snow",
    "ザラメ": "Granular",
    "ざらめ": "Granular",
    "シャーベット": "Slush",
    "アイスバーン": "Icy",
    "硬め": "Firm",
    "人工雪": "Machine-Made",
}


def _extract_quality(html: str, pattern: re.Pattern[str], line_break: str) -> str | None:
    match = pattern.search(html)
    if not match:
        return None
    cell = re.sub(r"<br\b[^>]*>", line_break, match.group(1), flags=re.IGNORECASE)
    text = unescape(_TAG_RE.sub("", cell))
    cleaned = " ".join(text.split())
    if not cleaned.strip("-—– "):
        return None
    return cleaned


def translate_snow_quality(raw: str) -> str:
    """Map Japanese SURF&SNOW snow quality terms to English."""
    compact = "".join(raw.split())
    return SNOW_QUALITY_EN.get(compact, raw)


def parse_snow_quality(html: str) -> str | None:
    """Keep the Japanese report verbatim for display."""
    return _extract_quality(html, _SNOW_QUALITY_JA_RE, line_break="")


def parse_snow_quality_en(html: str) -> str | None:
    """Extract English snow quality from a Japan Ski Guide page."""
    return _extract_quality(html, _SNOW_QUALITY_EN_RE, line_break=" ")


def fetch_snow_quality(
    surfsnow_id: str, client: httpx.Client, *, has_jsg_en: bool = False
) -> SurfaceReport | None:
    """Neither quality cell supplies an update time. Keep the read time on cache hits."""
    if has_jsg_en:
        try:
            en_resp = client.get(
                JSG_EN_SPOT_URL.format(surfsnow_id=surfsnow_id),
                headers={"User-Agent": USER_AGENT},
                timeout=10,
            )
            en_resp.raise_for_status()
            if (en_quality := parse_snow_quality_en(en_resp.text)) is not None:
                return SurfaceReport(
                    text=en_quality, source=JSG_REPORT, as_of=None, fetched_at=datetime.now(JST)
                )
        except httpx.HTTPError:
            pass

    url = SURFSNOW_SPOT_URL.format(surfsnow_id=surfsnow_id)
    try:
        response = client.get(url, headers={"User-Agent": USER_AGENT}, timeout=10)
        response.raise_for_status()
    except httpx.HTTPError:
        return None
    if (raw := parse_snow_quality(response.text)) is None:
        return None
    return SurfaceReport(text=raw, source=SURFSNOW_REPORT, as_of=None, fetched_at=datetime.now(JST))

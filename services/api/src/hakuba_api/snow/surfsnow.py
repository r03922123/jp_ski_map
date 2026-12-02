"""SURF&SNOW / Japan Ski Guide HTML parser for resort-reported snow quality."""

import re

import httpx

from hakuba_api.common.upstream import USER_AGENT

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


def _extract_quality(html: str, pattern: re.Pattern[str]) -> str | None:
    match = pattern.search(html)
    if not match:
        return None
    text = _TAG_RE.sub("", match.group(1))
    cleaned = " ".join(text.split())
    if not cleaned or cleaned in {"-", "--", "---"}:
        return None
    return cleaned


def translate_snow_quality(raw: str) -> str:
    """Map Japanese SURF&SNOW snow quality terms to English."""
    compact = "".join(raw.split())
    return SNOW_QUALITY_EN.get(compact, raw)


def parse_snow_quality(html: str) -> str | None:
    """Extract resort-reported snow quality from a SURF&SNOW page, translated to English."""
    raw = _extract_quality(html, _SNOW_QUALITY_JA_RE)
    return translate_snow_quality(raw) if raw is not None else None


def parse_snow_quality_en(html: str) -> str | None:
    """Extract English snow quality from a Japan Ski Guide page."""
    return _extract_quality(html, _SNOW_QUALITY_EN_RE)


def fetch_snow_quality(
    surfsnow_id: str, client: httpx.Client, *, has_jsg_en: bool = False
) -> str | None:
    """Fetch English snow quality, preferring Japan Ski Guide EN and falling back to SURF&SNOW."""
    if has_jsg_en:
        try:
            en_resp = client.get(
                JSG_EN_SPOT_URL.format(surfsnow_id=surfsnow_id),
                headers={"User-Agent": USER_AGENT},
                timeout=10,
            )
            en_resp.raise_for_status()
            if (en_quality := parse_snow_quality_en(en_resp.text)) is not None:
                return en_quality
        except httpx.HTTPError:
            pass

    url = SURFSNOW_SPOT_URL.format(surfsnow_id=surfsnow_id)
    try:
        response = client.get(url, headers={"User-Agent": USER_AGENT}, timeout=10)
        response.raise_for_status()
    except httpx.HTTPError:
        return None
    return parse_snow_quality(response.text)

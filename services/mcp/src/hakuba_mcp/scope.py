"""What is outside Hakuba Valley, for OUT_OF_SCOPE. The API snaps a far point to the edge of its
map and answers (a 5 h walk and a shuttle from Nagano City, 2026-12-27), so the tools check first.
"""

import re
import unicodedata

# The valley and Omachi, where the shuttles also stop. The API's own check is in its PR 287; a test
# keeps every stop and resort entrance in data/ inside this box.
SOUTH, WEST, NORTH, EAST = 36.48, 137.75, 36.90, 137.95

# Places people ask about that are not in the valley. "Nagano" alone is also the prefecture in every
# Hakuba address, so it counts only as the city, its station or the whole query.
_OUTSIDE = re.compile(
    r"^nagano$|\bnagano[ -](?:city|station|sta\b|eki|shinkansen)"
    r"|長野(?:駅|市)|^長野$|zenko-?ji|善光寺"
    r"|\bmatsumoto\b|松本(?:駅|市|城)|\bkaruizawa\b|軽井沢"
    r"|\btokyo\b|東京|\bosaka\b|大阪|\bkyoto\b|京都|\bnagoya\b|名古屋|\bkanazawa\b|金沢"
    r"|\bnarita\b|成田空港|\bhaneda\b|羽田"
    r"|\bsnow monkey|\bjigokudani\b|地獄谷|\bnozawa\b|野沢|野澤|\bshiga kogen\b|志賀高原"
    r"|\bmyoko\b|妙高|\bmadarao\b|斑尾|\bniseko\b|ニセコ|二世谷|\bfurano\b|富良野|\brusutsu\b|留寿都"
    r"|\btomamu\b|トマム|\bzao\b|蔵王|藏王|\bappi\b|安比|\bnaeba\b|苗場"
)
_IN_VALLEY = re.compile(r"hakuba|白馬|白马|omachi|大町|otari|小谷")


def _norm(text: str) -> str:
    return unicodedata.normalize("NFKC", text).casefold()


def outside_name(text: str) -> str | None:
    """The place outside the valley that `text` names, or None."""
    norm = _norm(text).strip()
    if "://" in norm or _IN_VALLEY.search(norm):
        return None
    found = _OUTSIDE.search(norm)
    return found.group(0).strip() if found else None


def names_it(outside: str, names: list[str]) -> bool:
    """One of these results really carries the name (a lodge called Matsumoto)."""
    return any(outside in _norm(name) for name in names)


def outside_point(place: str) -> bool:
    """A well-formed 'lat,lng' outside the area. A malformed one is the API's to refuse."""
    try:
        lat, lng = (float(x) for x in place.split(","))
    except ValueError:
        return False
    return not (SOUTH <= lat <= NORTH and WEST <= lng <= EAST)

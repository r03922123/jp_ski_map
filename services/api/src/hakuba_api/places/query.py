"""What the typed or pasted text is: a hotel-site link or title, a category, a Google Maps link."""

import re
from dataclasses import dataclass, replace
from typing import Literal
from urllib.parse import parse_qs, unquote, unquote_plus, urlparse

import httpx

from hakuba_api.common import USER_AGENT, Coord, UpstreamError
from hakuba_api.places.index import normalize
from hakuba_api.places.lodging import Place
from hakuba_api.ratelimit import spend_upstream
from hakuba_api.timing import timed

# 1. Turn what people paste from hotel sites into a searchable name (SPEC-place-search v1.3).
#
# A hotel-site URL is read as text only, never fetched: its path usually carries the hotel's
# name ("booking.com/hotel/jp/hakuba-tokyu.html"). A copied page title loses its site noise
# ("Phoenix Hotel, Hakuba – Updated 2026 Prices" → "Phoenix Hotel"). Anything else, including
# Google Maps links (part 3, below), passes through unchanged.

# Place words that follow a hotel's name in titles and URLs ("…, Hakuba (Japan)").
_LOCALITY = {"hakuba", "mura", "hakuba-mura", "otari", "omachi", "nagano", "japan", "jp"}
_NOISE = re.compile(
    r"(?i)\b(updated \d{4} prices|hotel reviews|reviews|prices|deals|booking\.com|"
    r"expedia|agoda|tripadvisor|hotels\.com|trip\.com)\b"
)
_SEPARATOR = re.compile(r"\s+[|–—-]\s+|[:,]\s+")
_WORD = re.compile(r"[^\W_]+(?:-[^\W_]+)*")


def _slug_words(slug: str) -> str:
    words = [w for w in re.split(r"[-_+\s]+", slug.lower()) if w]
    if words[-1:] == ["japan"]:  # "…-hotel-hakuba-japan": drop the town too
        words.pop()
        if words and words[-1] in _LOCALITY:
            words.pop()
    return " ".join(words)


def _from_url(text: str) -> str | None:
    """Name words from a known hotel-site URL, or None when it isn't one."""
    try:
        url = urlparse(text)
    except ValueError:
        return None
    host = (url.hostname or "").lower()
    path = unquote(url.path)
    patterns = [
        ("booking.com", r"/hotel/[a-z]{2}/([^/.]+)"),
        ("agoda.", r"^/([^/]+)/hotel/"),
        ("expedia.", r"-Hotels-(.+?)\.h\d+"),
        ("hotels.com", r"/ho\d+/([^/]+)"),
        ("trip.com", r"/hotels/[^/]*-hotel-detail-\d+/([^/]+)"),
    ]
    for site, pattern in patterns:
        if site in host and (m := re.search(pattern, path)):
            return _slug_words(m.group(1))
    return None


def _strip_title_noise(text: str) -> str:
    """Cut at the first separator after which only site noise or place words follow."""
    for sep in _SEPARATOR.finditer(text):
        rest = text[sep.end() :]
        if _NOISE.search(rest):
            return text[: sep.start()]
        words = [w.lower() for w in _WORD.findall(rest)]
        if words and all(w in _LOCALITY for w in words):
            return text[: sep.start()]
    return text


def clean_query(text: str) -> str:
    text = " ".join(text.split())
    if re.match(r"(?i)^https?://", text):
        return _from_url(text) or text
    return _strip_title_noise(text).strip()


# 2. Category intent in a search query: "coffee near Happo" is a café search, not a name search.
#
# The UI's chips (Resorts / Stops / Food & drink / Stays / Onsen) pass a category explicitly;
# typed text gets one only when it is unambiguous: nothing but category words ("ramen",
# "hot spring"), or category words, a place word (near / in / at / around) and the place
# ("coffee near Happo"). "Endless Bar" and "Hakuba Onsen Hotel" stay name searches.

Category = Literal["resorts", "stops", "food", "stays", "onsen"]
CATEGORIES: tuple[Category, ...] = ("resorts", "stops", "food", "stays", "onsen")

# Photon (OSM) tags per category searched outside our own index
FOOD_TAGS = (
    "amenity:cafe",
    "amenity:restaurant",
    "amenity:fast_food",
    "amenity:bar",
    "amenity:pub",
    "amenity:food_court",
    "shop:bakery",
    "shop:coffee",
)
COFFEE_TAGS = ("amenity:cafe", "shop:coffee")
BAR_TAGS = ("amenity:bar", "amenity:pub")
BAKERY_TAGS = ("shop:bakery",)
ONSEN_TAGS = ("amenity:public_bath", "leisure:spa", "natural:hot_spring")

# word → (category, the OSM tags that answer it): "coffee" is answered by cafés alone, and
# never filled up with restaurants, which a skier who asked for coffee did not ask for
_WORDS: dict[str, tuple[Category, tuple[str, ...]]] = {
    **{w: ("food", COFFEE_TAGS) for w in ("coffee", "cafe", "café", "cafes", "cafés", "espresso",
                                   "latte", "かふぇ", "こーひー", "珈琲", "喫茶")},
    **{w: ("food", BAR_TAGS) for w in ("bar", "bars", "pub", "beer")},
    **{w: ("food", BAKERY_TAGS) for w in ("bakery",)},
    **{w: ("food", FOOD_TAGS) for w in ("food", "eat", "restaurant", "restaurants", "ramen",
                                    "sushi", "soba", "udon", "pizza", "burger",
                                    "izakaya", "drink", "drinks",
                                    "lunch", "dinner", "breakfast", "brunch", "dining",
                                    "れすとらん", "らーめん", "ラーメン", "居酒屋", "食事")},
    **{w: ("onsen", ONSEN_TAGS) for w in ("onsen", "onsens", "spa", "bath", "baths", "温泉",
                                     "日帰り温泉", "銭湯")},
}  # fmt: skip
_PHRASES: dict[str, tuple[Category, tuple[str, ...]]] = {
    "hot spring": ("onsen", ONSEN_TAGS),
    "hot springs": ("onsen", ONSEN_TAGS),
    "public bath": ("onsen", ONSEN_TAGS),
}
_PLACE_WORDS = frozenset({"near", "in", "at", "around", "by", "close", "to", "nearby", "の近く"})
_FILLER = frozenset({"a", "the", "some", "good", "best", "place", "places", "for", "get", "me",
                     "shop", "shops"})  # fmt: skip
_SPLIT = re.compile(r"\s+")


@dataclass(frozen=True)
class Intent:
    category: Category
    tags: tuple[str, ...]  # the OSM tags of what was asked for, and of nothing else
    anchor: str | None  # the place after "near" ("happo"), resolved against the index


def _hit(word: str) -> tuple[Category, tuple[str, ...]] | None:
    return _WORDS.get(word) or _PHRASES.get(word.replace("_", " "))


def parse_intent(query: str) -> Intent | None:
    """The category a typed query asks for, or None for a name search."""
    text = normalize(query)
    for phrase in _PHRASES:
        text = text.replace(phrase, f" {phrase.replace(' ', '_')} ")
    words = [w for w in _SPLIT.split(text) if w]
    # "<category> near <place>": what follows the place word is a name, whatever words it
    # holds ("coffee near Happo Onsen")
    asked = next((i for i, w in enumerate(words) if _hit(w)), None)
    if asked is not None:
        at = next((i for i, w in enumerate(words) if i > asked and w in _PLACE_WORDS), None)
        if at is not None and at + 1 < len(words):
            name = " ".join(w for w in words[at + 1 :] if w not in _PLACE_WORDS | _FILLER)
            head = parse_intent(" ".join(words[:at]).replace("_", " "))
            if head is None or head.anchor is not None:
                return None
            return replace(head, anchor=name.replace("_", " ") or None)
    found: list[tuple[Category, tuple[str, ...]]] = []
    rest: list[str] = []
    for w in words:
        hit = _hit(w)
        if hit:
            found.append(hit)
        else:
            rest.append(w)
    if not found or len({c for c, _ in found}) > 1:
        return None
    rest = [w for w in rest if w not in _FILLER]
    anchor: str | None = None
    if rest:
        # only "<category> near <place>": a category word inside a name is a name search
        place_word = next((i for i, w in enumerate(rest) if w in _PLACE_WORDS), None)
        if place_word != 0:
            return None
        anchor = " ".join(w for w in rest if w not in _PLACE_WORDS) or None
    # "coffee bakery" asks for both; "food" beside a narrower word adds nothing ("coffee, food")
    narrow = [tags for _, tags in found if tags != FOOD_TAGS] or [found[0][1]]
    tags = tuple(dict.fromkeys(t for ts in narrow for t in ts))
    return Intent(category=found[0][0], tags=tags, anchor=anchor)


# 3. Read coordinates out of a pasted Google Maps link — no Google API involved.
#
# The only network call is one HEAD request to resolve a maps.app.goo.gl short link
# the user pasted; the redirect target is read, never fetched.

SHORT_LINK_HOSTS = {"maps.app.goo.gl", "goo.gl"}
_GOOGLE_HOST = re.compile(r"^(www\.|maps\.)?google\.[a-z.]+$")
_NUM = r"(-?\d{1,3}\.\d+)"
_PIN = re.compile(rf"!3d{_NUM}!4d{_NUM}")
_VIEWPORT = re.compile(rf"@{_NUM},{_NUM}")
_LAT_LNG = re.compile(rf"^\s*{_NUM}\s*,\s*{_NUM}\s*$")
_PLACE_NAME = re.compile(r"/maps/place/([^/@]+)")


def is_google_maps_url(text: str) -> bool:
    url = urlparse(text.strip())
    if url.scheme not in ("http", "https"):
        return False
    host = url.hostname or ""
    if host in SHORT_LINK_HOSTS:
        return True
    if not _GOOGLE_HOST.match(host):
        return False
    return host.startswith("maps.") or url.path.startswith("/maps")


def is_short_link(text: str) -> bool:
    return (urlparse(text.strip()).hostname or "") in SHORT_LINK_HOSTS


def _coords(url: str) -> tuple[float, float] | None:
    # The place pin (!3d!4d) beats the viewport centre (@lat,lng).
    if m := _PIN.search(url) or _VIEWPORT.search(url):
        return float(m.group(1)), float(m.group(2))
    for key in ("q", "query", "ll", "center"):
        for value in parse_qs(urlparse(url).query).get(key, []):
            if m := _LAT_LNG.match(value):
                return float(m.group(1)), float(m.group(2))
    return None


def parse_google_maps_url(url: str) -> Place | None:
    coords = _coords(url)
    if coords is None:
        return None
    lat, lng = coords
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None
    name = m.group(1) if (m := _PLACE_NAME.search(url)) else None
    return Place(
        id="gmaps-link",
        name=unquote_plus(name) if name else "Dropped pin",
        kind="other",
        coord=Coord(lat=lat, lng=lng),
        address=None,
        source="gmaps-link",
    )


def resolve_short_link(url: str, timeout_s: float = 5) -> str | None:
    """Follow exactly one redirect of a Google short link; never any other host."""
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or parsed.hostname not in SHORT_LINK_HOSTS:
        return None
    spend_upstream("gmaps-link")
    try:
        with timed("gmaps-link"):  # only the request: a refused or rejected link made none
            response = httpx.head(
                url.strip(),
                follow_redirects=False,
                timeout=timeout_s,
                headers={"User-Agent": USER_AGENT},
            )
    except httpx.HTTPError as exc:
        raise UpstreamError("gmaps-link", type(exc).__name__) from exc
    if response.is_server_error or response.status_code in (403, 408, 429):
        raise UpstreamError("gmaps-link", f"HTTP {response.status_code}")
    if response.is_redirect:
        return response.headers.get("location")
    return None

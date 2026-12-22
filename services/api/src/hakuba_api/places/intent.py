"""Category intent in a search query: "coffee near Happo" is a café search, not a name search.

The UI's chips (Resorts / Stops / Food & drink / Stays / Onsen) pass a category explicitly;
typed text gets one only when it is unambiguous: nothing but category words ("ramen",
"hot spring"), or category words, a place word (near / in / at / around) and the place
("coffee near Happo"). "Endless Bar" and "Hakuba Onsen Hotel" stay name searches.
"""

import re
from dataclasses import dataclass
from typing import Literal

from hakuba_api.places.index import normalize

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
ONSEN_TAGS = ("amenity:public_bath", "leisure:spa", "natural:hot_spring")

# word → (category, whether it asks for coffee in particular)
_WORDS: dict[str, tuple[Category, bool]] = {
    **{w: ("food", True) for w in ("coffee", "cafe", "café", "cafes", "cafés", "espresso",
                                   "latte", "かふぇ", "こーひー", "珈琲", "喫茶")},
    **{w: ("food", False) for w in ("food", "eat", "restaurant", "restaurants", "ramen",
                                    "sushi", "soba", "udon", "pizza", "burger", "bakery",
                                    "bar", "bars", "pub", "izakaya", "beer", "drink", "drinks",
                                    "lunch", "dinner", "breakfast", "brunch", "dining",
                                    "れすとらん", "らーめん", "ラーメン", "居酒屋", "食事")},
    **{w: ("onsen", False) for w in ("onsen", "onsens", "spa", "bath", "baths", "温泉",
                                     "日帰り温泉", "銭湯")},
}  # fmt: skip
_PHRASES: dict[str, tuple[Category, bool]] = {
    "hot spring": ("onsen", False),
    "hot springs": ("onsen", False),
    "public bath": ("onsen", False),
}
_PLACE_WORDS = frozenset({"near", "in", "at", "around", "by", "close", "to", "nearby", "の近く"})
_FILLER = frozenset({"a", "the", "some", "good", "best", "place", "places", "for", "get", "me"})
_SPLIT = re.compile(r"\s+")


@dataclass(frozen=True)
class Intent:
    category: Category
    coffee: bool  # the query asks for coffee in particular: cafés come first
    anchor: str | None  # the place after "near" ("happo"), resolved against the index


def parse_intent(query: str) -> Intent | None:
    """The category a typed query asks for, or None for a name search."""
    text = normalize(query)
    for phrase in _PHRASES:
        text = text.replace(phrase, f" {phrase.replace(' ', '_')} ")
    words = [w for w in _SPLIT.split(text) if w]
    found: list[tuple[Category, bool]] = []
    rest: list[str] = []
    for w in words:
        hit = _WORDS.get(w) or _PHRASES.get(w.replace("_", " "))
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
    return Intent(category=found[0][0], coffee=any(c for _, c in found), anchor=anchor)

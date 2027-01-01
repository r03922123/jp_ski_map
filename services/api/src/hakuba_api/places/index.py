"""In-memory place index for search-as-you-type. Pure matching; loaders are injected.

Sources: bus stops, resorts (+ base areas) and the lodging snapshot —
about 1,000 names we already hold, so suggestions never wait on the network.
See SPEC-place-search.md v1.2.
"""

import re
import unicodedata
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from hakuba_api.bus.models import BusStop
from hakuba_api.catalog import Resort
from hakuba_api.common import Coord, km
from hakuba_api.places.kana import sound_key, to_romaji
from hakuba_api.places.lodging import Place

Kind = Literal["resort", "stop", "lodging", "place"]
KIND_ORDER: dict[str, int] = {k: i for i, k in enumerate(Kind.__args__)}  # type: ignore[attr-defined]

MIN_FUZZY_LEN = 4
MAX_EDITS = 2
LONG_WORD = 8  # from this length a query word may carry two typos
# A reading that sounds like the query word ("guresu" for "grace") counts as a full
# match, a hair below a spelled one (more for a one-word query, below); keys need 3
# consonants ("tokyu"/"tokiwa" are "tk").
SOUND_MATCH = 0.99
SOUND_PENALTY = 2
# a one-word query's sound match loses the whole coverage bonus (at most 5), so a
# one-word reading can't outrank a longer name that spells it ("haven": Haven Lodge)
SOLO_SOUND_PENALTY = 5
MIN_SOUND_KEY = 3
# A reading approximates a name (unknown kanji dropped), so it stays below the
# exact (100) and name-prefix (90) tiers: 乗鞍荘 reads "norikura" but isn't named it.
READING_MAX = 85
# ...and one point below a name that spells the query as well: "bar" is Endless Bar, not the
# ホテル サニーバレー reading "sani bare" (SPEC-place-search v1.5).
READING_PENALTY = 1
# Area-only queries mean the well-known place: this clears the name-prefix tier, so
# "goryu" gives the resort before the "Goryu Hon-dorinishi" bus stop.
RESORT_PROMINENCE = 15
MISSING_GENERIC_PENALTY = 3

# Words that say what a place is, or where, rather than which one: a query may carry
# them ("The Ridge Hotel & Apartments Hakuba") without the name having them, and they
# never make two different hotels match (SPEC-place-search v1.3).
GENERIC = frozenset(
    {
        "the", "by", "and", "&", "of", "at", "in", "a",
        "hotel", "hotels", "inn", "lodge", "lodges", "chalet", "chalets", "apartment",
        "apartments", "resort", "house", "pension", "onsen", "ryokan", "villa", "villas",
        "cottage", "cottages", "hostel", "guesthouse", "guest", "condominium", "restaurant",
        "hakuba", "japan", "nagano", "mura",
        # areas: where a place is, not which one ("Granjam Tsugaike" ≠ "Tsugaike Berghaus")
        "happo", "echoland", "wadano", "goryu", "iwatake", "tsugaike", "kamishiro", "sakka",
        "misorano", "norikura", "cortina", "otari", "omachi", "hokujo", "kogen", "valley",
        "ほてる", "ぺんしょん", "白馬",
    }
)  # fmt: skip

# Names people type for a resort that its own data doesn't start with ("白馬八方尾根スキー場").
RESORT_ALIASES = {
    "happo-one": ["八方尾根"],
    "goryu": ["五竜"],
    "iwatake": ["岩岳"],
    "tsugaike": ["つがいけ", "栂池高原"],
    "norikura": ["乗鞍温泉"],
    "cortina": ["コルチナ"],
    "sanosaka": ["さのさか"],
    "kashimayari": ["鹿島槍"],
    "jigatake": ["爺ガ岳"],
    "hakuba47": ["白馬47"],
}
RESORT_AREAS = (
    "happo", "goryu", "iwatake", "tsugaike", "norikura", "cortina", "sanosaka", "kashimayari",
    "jigatake",
)  # fmt: skip

# Generic words that say a query wants somewhere to stay. "resort", "house" and "onsen" are
# left out because ski resorts and baths use them too.
LODGING_WORDS = frozenset(
    {
        "hotel", "hotels", "inn", "lodge", "lodges", "chalet", "chalets", "apartment",
        "apartments", "pension", "ryokan", "villa", "villas", "cottage", "cottages", "hostel",
        "guesthouse",
    }
)  # fmt: skip
# Written in kana these sit inside unspaced names (パノラマホテル), so they match by substring.
KANA_LODGING_WORDS = {"ほてる": "hotel", "ぺんしょん": "pension"}


@dataclass(frozen=True)
class Entry:
    id: str
    kind: Kind
    name: str
    name_ja: str | None
    aliases: list[str]
    coord: Coord
    detail: str
    # romaji of Japanese names (ホテルグレース白馬 → "hotel guresu hakuba"), matched by sound
    readings: tuple[str, ...] = ()


@dataclass(frozen=True)
class Hit:
    entry: Entry
    score: float
    match: tuple[int, int] | None  # span in `name` to highlight
    distance_km: float

    @property
    def name(self) -> str:
        return self.entry.name

    @property
    def detail(self) -> str:
        return self.entry.detail


@lru_cache(maxsize=16_384)  # index names repeat on every query
def normalize(text: str) -> str:
    """NFKC, case-folded, katakana folded to hiragana, whitespace collapsed."""
    folded = "".join(
        chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c
        for c in unicodedata.normalize("NFKC", text).casefold()
    )
    return " ".join(folded.split())


_TOKEN = re.compile(r"[^\s\-・,./()（）]+")


def tokenize(text: str) -> list[str]:
    return _TOKEN.findall(text)


def _edits(a: str, b: str, cap: int = MAX_EDITS) -> int:
    """Levenshtein distance, capped (returns cap + 1 once exceeded)."""
    la, lb = len(a), len(b)
    diff = la - lb
    if diff > cap or diff < -cap:
        return cap + 1
    if a == b:
        return 0
    if cap == 1:
        # Fast O(L) check using C-level slice comparison (zero allocations).
        if diff == 0:
            for i in range(la):
                if a[i] != b[i]:
                    return 1 if a[i + 1 :] == b[i + 1 :] else 2
            return 0
        if diff == 1:
            for i in range(lb):
                if a[i] != b[i]:
                    return 1 if a[i + 1 :] == b[i:] else 2
            return 1
        # diff == -1
        for i in range(la):
            if a[i] != b[i]:
                return 1 if a[i:] == b[i + 1 :] else 2
        return 1
    prev = list(range(lb + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        row_min = i
        for j, cb in enumerate(b, 1):
            v = prev[j - 1] if ca == cb else min(prev[j], cur[j - 1], prev[j - 1]) + 1
            cur.append(v)
            if v < row_min:
                row_min = v
        if row_min > cap:
            return cap + 1
        prev = cur
    return prev[-1]


def _token_match(
    q: str,
    tokens: Sequence[str],
    by_sound: bool = False,
    *,
    q_sound_key: str | None = None,
    token_sound_keys: frozenset[str] | None = None,
) -> float | None:
    """How well one query token matches some name token: 1 prefix (or, against a reading,
    the same sound), <1 fuzzy, None no."""
    for t in tokens:
        if t.startswith(q):
            return 1.0
    if by_sound and q not in GENERIC and len(q) >= MIN_FUZZY_LEN:
        key = q_sound_key if q_sound_key is not None else sound_key(q)
        if len(key) >= MIN_SOUND_KEY:
            if token_sound_keys is not None:
                if key in token_sound_keys:
                    return SOUND_MATCH
            elif any(sound_key(t) == key for t in tokens if t not in GENERIC):
                return SOUND_MATCH
    if len(q) >= MIN_FUZZY_LEN:
        # one typo in a short word, two in a long one: "ridge" must not become "lodge"
        cap = MAX_EDITS if len(q) >= LONG_WORD else 1
        best = cap + 1
        for t in tokens:
            d = _edits(q, t, cap)
            if d < best:
                best = d
                if best == 1:
                    break
        if best <= cap:
            return 1 - best / (len(q) + 1)
    return None


def distinctive(tokens: Sequence[str]) -> list[str]:
    return [t for t in tokens if t not in GENERIC]


_RESORT_ALIAS_NORMS: tuple[str, ...] = tuple(
    normalize(n) for aliases in RESORT_ALIASES.values() for n in aliases
)


def asks_for_resort(tokens: Sequence[str]) -> bool:
    """Whether the words name an area or a resort and nothing else, also half typed: "goryu",
    "gory", "八方". Two characters are enough in Japanese, three in Latin letters."""
    words = distinctive(tokens)
    if len(words) != 1:
        return not words
    word = words[0]
    if word.isascii():
        return len(word) >= 3 and any(area.startswith(word) for area in RESORT_AREAS)
    return len(word) >= 2 and any(n.startswith(word) for n in _RESORT_ALIAS_NORMS)


def only_lodging_words(query: str) -> bool:
    """Whether the query names a type of lodging and nothing else: "hotel", "ホテル"."""
    words = [KANA_LODGING_WORDS.get(t, t) for t in tokenize(normalize(query))]
    return bool(words) and all(w in LODGING_WORDS for w in words)


def shares_distinctive_word(query: str, name: str) -> bool:
    """True when `name` contains one of the query's distinctive words (all words when
    the query has none): the relevance check for results from outside our index."""
    q_tokens = tokenize(normalize(query))
    wanted = distinctive(q_tokens) or q_tokens
    tokens = tokenize(normalize(name))
    return any(_token_match(t, tokens) is not None for t in wanted)


def names_a_place(query: str, name: str) -> bool:
    """Stricter than `shares_distinctive_word`: a query of only area and generic words
    ("Wadano Onsen Hotel") names no particular place, so nothing matches it."""
    return bool(distinctive(tokenize(normalize(query)))) and shares_distinctive_word(query, name)


def fits_lodging_words(query: str, kind: str, names: list[str]) -> bool:
    """False for a place that isn't lodging when the query names a type of lodging the place
    doesn't carry: "Hakuba Park Hotel" must not answer with the "… Parking" bus stop. A bus stop
    named only for what the query names stays: "The Gakusui Hotel" keeps the "The Gakusui" stop."""
    q_tokens = tokenize(normalize(query))
    wanted = {KANA_LODGING_WORDS.get(t, t) for t in q_tokens} & LODGING_WORDS
    if kind == "lodging" or not wanted:
        return True
    q_distinctive = set(distinctive(q_tokens))
    for name in map(normalize, names):
        tokens = tokenize(name.replace("&", " "))
        named_only_for_it = (
            kind == "stop" and q_distinctive and q_distinctive == set(distinctive(tokens))
        )
        if wanted.intersection(tokens) or named_only_for_it:
            return True
        if any(word in wanted and kana in name for kana, word in KANA_LODGING_WORDS.items()):
            return True
    return False


def _score_tokens(
    q: str,
    q_tokens: Sequence[str],
    required: Sequence[str],
    optional: Sequence[str],
    q_sound_keys: Mapping[str, str],
    name: str,
    tokens: Sequence[str],
    by_sound: bool = False,
    token_sound_keys: frozenset[str] | None = None,
) -> float | None:
    if not q or not name:
        return None
    if q == name:
        return 100
    if name.startswith(q):
        return 90
    if not q_tokens:
        return None
    coverage = min(5, 5 * len(q_tokens) / max(len(tokens), 1))
    if len(q_tokens) == 1:
        qt = q_tokens[0]
        m = _token_match(
            qt,
            tokens,
            by_sound,
            q_sound_key=q_sound_keys.get(qt) if by_sound else None,
            token_sound_keys=token_sound_keys,
        )
        if m is not None and m >= SOUND_MATCH:
            return 80 + coverage - (SOLO_SOUND_PENALTY if m < 1.0 else 0)
        if q in name:
            return 70 + coverage
        return 40 + 20 * m + coverage if m is not None else None
    # every distinctive word must match; a missing generic word only costs a little
    matches: list[float] = []
    for t in required:
        m = _token_match(
            t,
            tokens,
            by_sound,
            q_sound_key=q_sound_keys.get(t) if by_sound else None,
            token_sound_keys=token_sound_keys,
        )
        if m is None:
            return None
        matches.append(m)
    missing = 0
    for t in optional:
        if (
            _token_match(
                t,
                tokens,
                by_sound,
                q_sound_key=q_sound_keys.get(t) if by_sound else None,
                token_sound_keys=token_sound_keys,
            )
            is None
        ):
            missing += 1
    penalty = MISSING_GENERIC_PENALTY * missing
    penalty += SOUND_PENALTY * sum(1 for m in matches if m < 1.0)
    if all(m >= SOUND_MATCH for m in matches):
        return 75 + coverage - penalty
    return 40 + 15 * (sum(matches) / len(matches)) + coverage - penalty


def _span(
    q: str, name: str, norm: str | None = None, first_token: str | None = None
) -> tuple[int, int] | None:
    n = normalize(name) if norm is None else norm
    if len(n) != len(name):  # NFKC changed lengths; a span would be misaligned
        return None
    i = n.find(q)
    if i < 0:
        first = first_token if first_token is not None else (tokenize(q)[0] if tokenize(q) else q)
        i = n.find(first)
        return (i, i + len(first)) if i >= 0 else None
    return (i, i + len(q))


@dataclass(frozen=True, slots=True)
class _PreparedEntry:
    entry: Entry
    norm_name: str
    names: tuple[tuple[str, tuple[str, ...]], ...]
    readings: tuple[tuple[str, tuple[str, ...], frozenset[str]], ...]
    lodging_tokens: frozenset[str]
    stop_distinctive: tuple[frozenset[str], ...]
    kana_lodging: frozenset[str]


def _prepare_entry(e: Entry) -> _PreparedEntry:
    raw_names = [e.name, *(([e.name_ja]) if e.name_ja else []), *e.aliases]
    norm_names: list[tuple[str, tuple[str, ...]]] = []
    lodging_toks: set[str] = set()
    stop_dist: list[frozenset[str]] = []
    kana_lodg: set[str] = set()
    for raw in raw_names:
        norm = normalize(raw)
        toks = tuple(tokenize(norm))
        norm_names.append((norm, toks))
        if e.kind != "lodging":
            ltoks = tokenize(norm.replace("&", " ")) if "&" in norm else toks
            lodging_toks.update(t for t in ltoks if t in LODGING_WORDS)
            if e.kind == "stop":
                stop_dist.append(frozenset(distinctive(ltoks)))
            for kana, word in KANA_LODGING_WORDS.items():
                if kana in norm:
                    kana_lodg.add(word)
    pre_readings: list[tuple[str, tuple[str, ...], frozenset[str]]] = []
    for r in e.readings:
        rtoks = tuple(tokenize(r))
        skeys = frozenset(sound_key(t) for t in rtoks if t not in GENERIC)
        pre_readings.append((r, rtoks, skeys))
    return _PreparedEntry(
        entry=e,
        norm_name=norm_names[0][0],
        names=tuple(norm_names),
        readings=tuple(pre_readings),
        lodging_tokens=frozenset(lodging_toks),
        stop_distinctive=tuple(stop_dist),
        kana_lodging=frozenset(kana_lodg),
    )


_PREPARED_CACHE: dict[int, tuple[int, Entry | None, Entry | None, list[_PreparedEntry]]] = {}


def _get_prepared(entries: list[Entry]) -> list[_PreparedEntry]:
    n = len(entries)
    if n == 0:
        return []
    key = id(entries)
    first, last = entries[0], entries[-1]
    cached = _PREPARED_CACHE.get(key)
    if cached is not None and cached[0] == n and cached[1] is first and cached[2] is last:
        return cached[3]
    prepared = [_prepare_entry(e) for e in entries]
    if len(_PREPARED_CACHE) > 32:
        _PREPARED_CACHE.clear()
    _PREPARED_CACHE[key] = (n, first, last, prepared)
    return prepared


def rank(entries: list[Entry], query: str, near: Coord, limit: int) -> list[Hit]:
    q = normalize(query)
    if not q:
        return []
    q_tokens = tuple(tokenize(q))
    # Only area/generic words ("iwatake", "gory"): the user means the well-known place,
    # so resorts come before nearer lodges and stops, like Google's prominence ranking.
    boost_resorts = asks_for_resort(q_tokens)
    q_distinctive = tuple(distinctive(q_tokens))
    required = q_distinctive or q_tokens
    optional = tuple(t for t in q_tokens if t not in required)
    q_sound_keys = {
        t: sound_key(t) for t in q_tokens if t not in GENERIC and len(t) >= MIN_FUZZY_LEN
    }
    wanted_lodging = frozenset(KANA_LODGING_WORDS.get(t, t) for t in q_tokens) & LODGING_WORDS
    q_distinctive_set = frozenset(q_distinctive)
    first_token = q_tokens[0] if q_tokens else q

    hits: list[Hit] = []
    for pe in _get_prepared(entries):
        e = pe.entry
        if (
            wanted_lodging
            and e.kind != "lodging"
            and not (wanted_lodging & pe.lodging_tokens)
            and not (wanted_lodging & pe.kana_lodging)
            and not (
                e.kind == "stop" and q_distinctive_set and q_distinctive_set in pe.stop_distinctive
            )
        ):
            continue
        best_score: float | None = None
        for norm, toks in pe.names:
            s = _score_tokens(q, q_tokens, required, optional, q_sound_keys, norm, toks)
            if s is not None and (best_score is None or s > best_score):
                best_score = s
        # a reading approximates the name (unknown kanji dropped): never an exact/prefix hit
        for r, rtoks, skeys in pe.readings:
            s = _score_tokens(
                q,
                q_tokens,
                required,
                optional,
                q_sound_keys,
                r,
                rtoks,
                by_sound=True,
                token_sound_keys=skeys,
            )
            if s is not None:
                rs = min(s, READING_MAX) - READING_PENALTY
                if best_score is None or rs > best_score:
                    best_score = rs
        if best_score is None:
            continue
        score = best_score + (RESORT_PROMINENCE if boost_resorts and e.kind == "resort" else 0)
        hits.append(Hit(e, score, _span(q, e.name, pe.norm_name, first_token), km(near, e.coord)))
    hits.sort(key=lambda h: (-h.score, h.distance_km, KIND_ORDER[h.entry.kind]))
    return hits[:limit]


def build_index(
    stops: list[BusStop],
    resorts: list[Resort],
    lodging: list[Place],
    readings: Mapping[str, Sequence[str]] | None = None,
    aliases: Mapping[str, Sequence[str]] | None = None,
) -> list[Entry]:
    """`readings` and `aliases` are the lodging extras by id (SPEC-place-search v1.5): the
    generated readings join the `kana.to_romaji` one, and reviewed aliases match as names."""
    readings = readings or {}
    aliases = aliases or {}
    entries: list[Entry] = []
    for s in stops:
        if s.coord:
            entries.append(
                Entry(s.id, "stop", s.name.en, s.name.ja, list(s.aliases), s.coord, "Bus stop")
            )
    for r in resorts:
        base = r.access_points[0]
        entries.append(
            Entry(
                r.id,
                "resort",
                r.name.en,
                r.name.ja,
                RESORT_ALIASES.get(r.id, []),
                base.coord,
                "Ski resort",
            )
        )
        if len(r.access_points) > 1:
            for ap in r.access_points:
                entries.append(
                    Entry(
                        f"{r.id}:{ap.id}",
                        "resort",
                        f"{r.name.en} · {ap.name.en}",
                        f"{r.name.ja} {ap.name.ja}" if r.name.ja and ap.name.ja else None,
                        [],
                        ap.coord,
                        "Ski resort base",
                    )
                )
    for p in lodging:
        japanese = p.name_ja or (None if p.name.isascii() else p.name)
        reading = to_romaji(japanese) if japanese else ""
        found = [reading, *(normalize(r) for r in readings.get(p.id, ()))]
        entries.append(
            Entry(
                p.id,
                "lodging",
                p.name,
                p.name_ja,
                list(aliases.get(p.id, ())),
                p.coord,
                p.kind.replace("_", " ").title(),
                readings=tuple(dict.fromkeys(r for r in found if r)),
            )
        )
    return entries

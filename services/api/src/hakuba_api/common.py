"""What every feature shares: wire models, geography, the data folder, request limits on dates
and text, a TTL cache, and how a third-party failure is named."""

import math
import os
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Hashable, Sized
from concurrent.futures import Future
from datetime import date, datetime
from pathlib import Path
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import AfterValidator, BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from hakuba_api.cache_keys import NOTHING_FOUND_S, longest


class ApiModel(BaseModel):
    """Base for every API-facing model: snake_case in Python, camelCase on the wire."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class Coord(ApiModel):
    lat: float
    lng: float


class LocalizedName(ApiModel):
    en: str
    ja: str


JST = ZoneInfo("Asia/Tokyo")

# Hakuba Valley, Jigatake (south) to Cortina (north)
HAKUBA_BBOX = {"south": 36.55, "west": 137.75, "north": 36.90, "east": 137.95}
# Where trips are planned: the shuttles also serve Omachi's station and onsen hotels
SERVICE_BBOX = {**HAKUBA_BBOX, "south": 36.48}


def km(a: Coord, b: Coord) -> float:
    """Great-circle distance on a 6,371 km sphere."""
    lat1, lng1, lat2, lng2 = map(math.radians, (a.lat, a.lng, b.lat, b.lng))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    )
    return 2 * 6371 * math.asin(math.sqrt(h))


def _inside(box: dict[str, float], coord: Coord) -> bool:
    return box["south"] <= coord.lat <= box["north"] and box["west"] <= coord.lng <= box["east"]


def in_hakuba(coord: Coord) -> bool:
    return _inside(HAKUBA_BBOX, coord)


def in_service_area(coord: Coord) -> bool:
    return _inside(SERVICE_BBOX, coord)


def data_dir() -> Path:
    override = os.environ.get("HAKUBA_DATA_DIR")
    if override is not None:
        return Path(override)
    # services/api/src/hakuba_api/common.py -> repo root is 4 levels up. Worked out here, not at
    # import, because a deployment path can be shallower and sets HAKUBA_DATA_DIR instead.
    return Path(__file__).resolve().parents[4] / "data"


# Timetables, seasons and snow are about this century. Dates far outside it are not
# plans; at the edges of what datetime holds (9999, year 1) the arithmetic overflows.
EARLIEST = date(2000, 1, 1)
LATEST = date(2100, 12, 31)
# A pasted Google Maps link can run to several hundred characters; a search never more
MAX_QUERY_CHARS = 2048


def _plausible_day(day: date) -> date:
    if not EARLIEST <= day <= LATEST:
        raise ValueError(f"date must be between {EARLIEST} and {LATEST}")
    return day


def _plausible_moment(moment: datetime) -> datetime:
    _plausible_day(moment.date())  # before any time-zone arithmetic can overflow
    # A time without a zone is Hakuba's. Python would take it for the server's: UTC on Vercel
    return moment if moment.tzinfo else moment.replace(tzinfo=JST)


PlausibleDateTime = Annotated[datetime, AfterValidator(_plausible_moment)]


def parse_lat_lng(value: str, name: str) -> Coord:
    """Parse a `lat,lng` query parameter; 422 on anything malformed or out of range."""
    parts = value.split(",")
    try:
        if len(parts) != 2:
            raise ValueError
        lat, lng = float(parts[0]), float(parts[1])
    except ValueError:
        raise HTTPException(422, f"{name} must be 'lat,lng'") from None
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise HTTPException(422, f"{name} is out of range")
    return Coord(lat=lat, lng=lng)


class TtlCache[K: Hashable, V]:
    """Thread-safe bounded LRU cache, registered in `cache_keys` under `name`, which also says how
    long an entry lives. An empty answer lives `NOTHING_FOUND_S` at most."""

    def __init__(self, name: str, max_size: int = 2048) -> None:
        self._ttl_s = longest(name, "process")
        self._max_size = max_size
        self._store: OrderedDict[K, tuple[float, V]] = OrderedDict()  # until when
        self._making: dict[K, Future[V]] = {}
        self._lock = threading.Lock()

    def _read(self, key: K) -> tuple[V] | None:
        hit = self._store.get(key)
        if hit is None:
            return None
        if time.monotonic() > hit[0]:
            del self._store[key]
            return None
        self._store.move_to_end(key)
        return (hit[1],)

    def get(self, key: K) -> V | None:
        with self._lock:
            hit = self._read(key)
            return hit[0] if hit else None

    def set(self, key: K, value: V) -> None:
        empty = isinstance(value, Sized) and len(value) == 0
        ttl = min(self._ttl_s, NOTHING_FOUND_S) if empty else self._ttl_s
        with self._lock:
            self._store[key] = (time.monotonic() + ttl, value)
            self._store.move_to_end(key)
            while len(self._store) > self._max_size:
                self._store.popitem(last=False)

    def get_or_make(self, key: K, make: Callable[[], V]) -> V:
        """The entry, or `make()`'s. Requests that miss the same key together make it once; if
        that fails all of them fail, and nothing is kept."""
        with self._lock:
            if (hit := self._read(key)) is not None:
                return hit[0]
            others = self._making.get(key)
            mine = Future[V]()
            if others is None:
                self._making[key] = mine
        if others is not None:
            return others.result()
        try:
            value = make()
        except BaseException as e:
            mine.set_exception(e)
            raise
        else:
            self.set(key, value)
            mine.set_result(value)
            return value
        finally:
            with self._lock:
                del self._making[key]

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


def user_agent(public_url: str | None) -> str:
    """Identify ourselves to the free services (Photon, Open-Meteo, ...): name + where we run."""
    return f"hakuba-ski-map/0.1 (personal trip planner; {public_url or 'local dev'})"


USER_AGENT = user_agent(os.environ.get("PUBLIC_URL"))


class UpstreamError(Exception):
    """A third-party service (Photon, Overpass, Open-Meteo, ...) failed."""

    def __init__(self, source: str, detail: str = "") -> None:
        super().__init__(f"{source}: {detail}")
        self.source = source


class UpstreamBusyError(UpstreamError):
    """Our own budget for that service is spent (ratelimit.py); it wasn't called."""

    def __init__(self, source: str) -> None:
        super().__init__(source, "over our request budget")


# Shared pooled HTTP client for upstream calls (Photon, Open-Meteo, Valhalla, Terrain):
# reuses TCP/TLS connections on warm serverless instances instead of handshaking per request.
import httpx as _httpx  # noqa: E402

HTTP_CLIENT = _httpx.Client(
    limits=_httpx.Limits(max_connections=32, max_keepalive_connections=16, keepalive_expiry=60),
)

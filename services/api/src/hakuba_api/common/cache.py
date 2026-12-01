import threading
import time
from collections import OrderedDict
from collections.abc import Hashable


class TtlCache[K: Hashable, V]:
    """Thread-safe bounded TTL/LRU cache."""

    def __init__(self, ttl_s: float, max_size: int = 2048) -> None:
        self._ttl_s = ttl_s
        self._max_size = max_size
        self._store: OrderedDict[K, tuple[float, V]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: K) -> V | None:
        now = time.monotonic()
        with self._lock:
            hit = self._store.get(key)
            if hit is None:
                return None
            if now - hit[0] > self._ttl_s:
                del self._store[key]
                return None
            self._store.move_to_end(key)
            return hit[1]

    def set(self, key: K, value: V) -> None:
        now = time.monotonic()
        with self._lock:
            self._store[key] = (now, value)
            self._store.move_to_end(key)
            while len(self._store) > self._max_size:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()

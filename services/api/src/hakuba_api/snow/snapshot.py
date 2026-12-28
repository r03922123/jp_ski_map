"""The snow snapshot: what each source last said that passed our checks (SPEC-api-contract,
"Snapshots, by source").

`run` is one ingest: keep the raw answers, let each source's partition move on or freeze, archive
the result if a value changed, and make it the current one. Pure but for the `Store` it is given.
"""

import gzip
import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Protocol

from pydantic import BaseModel, Field

from hakuba_api.common import JST
from hakuba_api.contract import REPORTED_SOURCES, ReportedSource
from hakuba_api.snow.models import LiftCount

log = logging.getLogger(__name__)

RAW_KEPT_DAYS = 90
# A depth that moves more than this since the last good reading waits for a second one to agree.
# A first choice, not measured: more than a heavy day's snow here.
MAX_DEPTH_JUMP_CM = 100
CLOCK_SKEW = timedelta(hours=1)

type Value = int | str | LiftCount


class Reading(BaseModel):
    """A value and its three times."""

    value: Value
    reported_at: datetime | None  # the source's own stamp; never filled from `fetched_at`
    fetched_at: datetime
    value_changed_at: datetime | None = None  # when we first read this value, not another
    location: str | None = None  # where a depth was measured, if the page says


type Fields = dict[str, Reading]


class Partition(BaseModel):
    version: int
    frozen: bool = False  # its last batch failed; the readings are the last good ones
    resorts: dict[str, Fields]
    held: dict[str, int] = Field(default_factory=dict)  # resort → a depth that jumped once


class Snapshot(BaseModel):
    format: int = 1
    run_id: str
    pinned: bool = False  # put here by a rollback; no run replaces it
    partitions: dict[ReportedSource, Partition]

    @property
    def version(self) -> str:
        return "+".join(
            f"{s}:{self.partitions[s].version}" for s in REPORTED_SOURCES if s in self.partitions
        )

    def values(self) -> dict[str, Value]:
        """Only what the sources say: no times, no checks."""
        return {
            f"{s}/{resort}/{field}": reading.value
            for s, part in self.partitions.items()
            for resort, fields in part.resorts.items()
            for field, reading in fields.items()
        }


def run_id_of(now: datetime) -> str:
    return f"{now.astimezone(UTC):%Y%m%dT%H%M%SZ}"


@dataclass(frozen=True)
class Batch:
    """One source's answers in one run; `readings` None when the source as a whole failed."""

    raw: dict[str, str]  # address → body, as it came
    readings: dict[str, Fields] | None


def _refused(field: str, r: Reading, lifts: Reading | None, now: datetime) -> str | None:
    if r.reported_at is not None and r.reported_at > now + CLOCK_SKEW:
        return "stamped in the future"
    if isinstance(r.value, int) and r.value < 0:
        return "below 0"
    if field == "reportedDepth" and r.value == 0:
        today = (
            lifts is not None
            and lifts.reported_at is not None
            and lifts.reported_at.astimezone(JST).date() == now.astimezone(JST).date()
        )
        closed = lifts is not None and isinstance(lifts.value, LiftCount) and lifts.value.open == 0
        if not (today and closed):
            return "a depth of 0 without a closed lift report"
    return None


def _merge(before: Fields, new: Fields, resort: str, held: dict[str, int], now: datetime) -> Fields:
    """The resort's readings after this batch. One that is missing or refused stays as it was,
    with its own times, so its age shows."""
    out = dict(before)
    for field, reading in new.items():
        if why := _refused(field, reading, new.get("lifts"), now):
            log.warning("%s %s left out: %s (%s)", resort, field, why, reading.value)
            continue
        old = before.get(field)
        if field == "reportedDepth" and isinstance(reading.value, int):
            jumped = (
                old is not None
                and isinstance(old.value, int)
                and abs(reading.value - old.value) > MAX_DEPTH_JUMP_CM
            )
            if jumped and held.get(resort) != reading.value:
                held[resort] = reading.value
                log.warning("%s depth jumped to %s, held for a second look", resort, reading.value)
                continue
            held.pop(resort, None)
        same = old is not None and old.value == reading.value
        since = old.value_changed_at if old is not None and same else reading.fetched_at
        out[field] = reading.model_copy(update={"value_changed_at": since})
    return out


def advance(
    before: Snapshot | None, batches: dict[ReportedSource, Batch], run_id: str, now: datetime
) -> Snapshot:
    """The next snapshot. Each source moves on by itself; one that failed stays, frozen."""
    partitions = dict(before.partitions) if before else {}
    for source, batch in batches.items():
        old = partitions.get(source)
        if not batch.readings or not any(batch.readings.values()):
            log.warning("%s failed: %s", source, "frozen" if old else "nothing to serve from it")
            if old:
                partitions[source] = old.model_copy(update={"frozen": True})
            continue
        held = dict(old.held) if old else {}
        resorts = dict(old.resorts) if old else {}
        for resort, fields in batch.readings.items():
            resorts[resort] = _merge(resorts.get(resort, {}), fields, resort, held, now)
        partitions[source] = Partition(
            version=(old.version if old else 0) + 1, resorts=resorts, held=held
        )
    return Snapshot(run_id=run_id, partitions=partitions)


class Conflict(Exception):
    """Someone else wrote the current snapshot since we read it."""


class Store(Protocol):
    """Where snapshots live. Nothing else may touch the storage service."""

    def put_raw(self, run_id: str, bundle: bytes) -> None:
        """`raw/{runId}.json.gz`, deleted after `RAW_KEPT_DAYS`."""
        ...

    def get_current(self) -> tuple[Snapshot, str] | None:
        """`latest.json` and its ETag, never from a cache. None: there is none yet."""
        ...

    def put_snapshot(self, snapshot: Snapshot) -> None:
        """`snapshots/{runId}.json`; writing one twice is an error."""
        ...

    def get_snapshot(self, run_id: str) -> Snapshot: ...

    def switch_pointer(self, snapshot: Snapshot, etag: str | None) -> None:
        """Write `latest.json` if its ETag is still this one (None: if there is none), or raise
        `Conflict`."""
        ...


class Ran(StrEnum):
    WROTE = "wrote"
    NOTHING_GOOD = "every source failed"
    PINNED = "pinned"
    CONFLICT = "conflict"


def bundle_of(batches: dict[ReportedSource, Batch], run_id: str, now: datetime) -> bytes:
    """Every answer of the run in one file: the free plan counts writes, not bytes."""
    body = {
        "runId": run_id,
        "fetchedAt": now.isoformat(),
        "sources": {source: batch.raw for source, batch in batches.items()},
    }
    return gzip.compress(json.dumps(body, ensure_ascii=False).encode(), mtime=0)


def run(store: Store, batches: dict[ReportedSource, Batch], now: datetime) -> Ran:
    run_id = run_id_of(now)
    store.put_raw(run_id, bundle_of(batches, run_id, now))
    current = store.get_current()
    before, etag = current or (None, None)
    if before is not None and before.pinned:
        log.warning("pinned to %s: raw kept, nothing else written", before.run_id)
        return Ran.PINNED
    if not any(b.readings and any(b.readings.values()) for b in batches.values()):
        return Ran.NOTHING_GOOD
    snapshot = advance(before, batches, run_id, now)
    if before is None or before.values() != snapshot.values():
        store.put_snapshot(snapshot)
    try:
        store.switch_pointer(snapshot, etag)
    except Conflict:  # the other run read the same sources: no retry
        log.warning("run %s: latest changed since it was read, not replaced", run_id)
        return Ran.CONFLICT
    return Ran.WROTE


def roll_back(store: Store, run_id: str) -> None:
    """Serve an archived snapshot, and keep serving it until `unpin`. Its partitions get new
    versions: a version names one content only, because caches are keyed by it."""
    current = store.get_current()
    old = store.get_snapshot(run_id)
    now = current[0].partitions if current else {}
    partitions = {
        source: part.model_copy(
            update={"version": max(part.version, now[source].version if source in now else 0) + 1}
        )
        for source, part in old.partitions.items()
    }
    pinned = old.model_copy(update={"pinned": True, "partitions": partitions})
    store.switch_pointer(pinned, current[1] if current else None)


def unpin(store: Store) -> None:
    current = store.get_current()
    if current is not None:
        store.switch_pointer(current[0].model_copy(update={"pinned": False}), current[1])

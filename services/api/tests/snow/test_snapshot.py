import gzip
import json
from datetime import datetime, timedelta

import pytest

from hakuba_api.common import JST
from hakuba_api.contract import ReportedSource
from hakuba_api.snow.models import LiftCount
from hakuba_api.snow.snapshot import (
    Batch,
    Conflict,
    Fields,
    Ran,
    Reading,
    Snapshot,
    Value,
    roll_back,
    run,
    unpin,
)

NOW = datetime(2026, 12, 27, 8, 0, tzinfo=JST)
HOUR = timedelta(hours=1)


class MemoryStore:
    """Keeps JSON text, so whatever does not survive a round trip shows here."""

    def __init__(self) -> None:
        self.raw: dict[str, bytes] = {}
        self.archive: dict[str, str] = {}
        self.latest: str | None = None
        self.writes = 0
        self.meanwhile: str | None = None  # what another run writes after our read

    def put_raw(self, run_id: str, bundle: bytes) -> None:
        self.raw[run_id] = bundle

    def get_current(self) -> tuple[Snapshot, str] | None:
        if self.latest is None:
            return None
        got = Snapshot.model_validate_json(self.latest), str(self.writes)
        if self.meanwhile:
            self.latest, self.meanwhile = self.meanwhile, None
            self.writes += 1
        return got

    def put_snapshot(self, snapshot: Snapshot) -> None:
        assert snapshot.run_id not in self.archive
        self.archive[snapshot.run_id] = snapshot.model_dump_json()

    def get_snapshot(self, run_id: str) -> Snapshot:
        return Snapshot.model_validate_json(self.archive[run_id])

    def switch_pointer(self, snapshot: Snapshot, etag: str | None) -> None:
        if etag != (None if self.latest is None else str(self.writes)):
            raise Conflict
        self.latest = snapshot.model_dump_json()
        self.writes += 1

    @property
    def now(self) -> Snapshot:
        assert self.latest is not None
        return Snapshot.model_validate_json(self.latest)


def page(at: datetime, **values: Value) -> Fields:
    return {f: Reading(value=v, reported_at=at, fetched_at=at) for f, v in values.items()}


def ingest(store: MemoryStore, at: datetime, valley: Fields | None, wn: Fields | None = None):
    batches: dict[ReportedSource, Batch] = {
        "hakubavalley": Batch({"page": "<html>"}, {"happo-one": valley} if valley else None)
    }
    if wn is not None:
        batches["weathernews"] = Batch({"obs": "{}"}, {"happo-one": wn} if wn else None)
    return run(store, batches, at)


def test_a_run_keeps_one_raw_bundle_named_by_its_utc_second():
    store = MemoryStore()
    assert ingest(store, NOW, page(NOW, reportedDepth=90)) is Ran.WROTE
    assert list(store.raw) == list(store.archive) == ["20261226T230000Z"]
    bundle = json.loads(gzip.decompress(store.raw["20261226T230000Z"]))
    assert bundle["sources"] == {"hakubavalley": {"page": "<html>"}}


def test_new_times_alone_move_latest_but_not_the_archive():
    store = MemoryStore()
    ingest(store, NOW, page(NOW, reportedDepth=90))
    ingest(store, NOW + HOUR, page(NOW + HOUR, reportedDepth=90))
    reading = store.now.partitions["hakubavalley"].resorts["happo-one"]["reportedDepth"]
    assert (reading.fetched_at, reading.value_changed_at) == (NOW + HOUR, NOW)
    assert store.now.version == "hakubavalley:2"
    assert len(store.archive) == 1
    ingest(store, NOW + 2 * HOUR, page(NOW + 2 * HOUR, reportedDepth=95))
    reading = store.now.partitions["hakubavalley"].resorts["happo-one"]["reportedDepth"]
    assert reading.value_changed_at == NOW + 2 * HOUR
    assert len(store.archive) == 2


def test_a_source_that_fails_freezes_and_the_other_moves_on():
    store = MemoryStore()
    ingest(store, NOW, page(NOW, reportedDepth=90), page(NOW, reportedDepth=80))
    assert ingest(store, NOW + HOUR, None, page(NOW + HOUR, reportedDepth=82)) is Ran.WROTE
    valley, wn = (store.now.partitions[s] for s in ("hakubavalley", "weathernews"))
    assert (valley.frozen, valley.version, wn.frozen, wn.version) == (True, 1, False, 2)
    assert valley.resorts["happo-one"]["reportedDepth"].fetched_at == NOW
    ingest(store, NOW + 2 * HOUR, page(NOW + 2 * HOUR, reportedDepth=90))
    assert not store.now.partitions["hakubavalley"].frozen


def test_when_every_source_fails_only_the_raw_answers_are_kept():
    store = MemoryStore()
    ingest(store, NOW, page(NOW, reportedDepth=90))
    before = store.latest
    assert ingest(store, NOW + HOUR, None) is Ran.NOTHING_GOOD
    assert (store.latest, len(store.raw)) == (before, 2)


def test_a_field_the_page_leaves_blank_keeps_its_last_value_and_times():
    store = MemoryStore()
    ingest(store, NOW, page(NOW, reportedDepth=90, newSnow=20))
    ingest(store, NOW + HOUR, page(NOW + HOUR, reportedDepth=90))
    new = store.now.partitions["hakubavalley"].resorts["happo-one"]["newSnow"]
    assert (new.value, new.reported_at) == (20, NOW)


def test_a_depth_that_jumps_waits_for_a_second_reading():
    store = MemoryStore()

    def depth_after(hours: int, cm: int) -> Value:
        at = NOW + hours * HOUR
        ingest(store, at, page(at, reportedDepth=cm))
        return store.now.partitions["hakubavalley"].resorts["happo-one"]["reportedDepth"].value

    assert [depth_after(0, 90), depth_after(1, 900), depth_after(2, 92)] == [90, 90, 92]
    assert [depth_after(3, 250), depth_after(4, 250)] == [92, 250]


def test_no_snow_is_believed_only_with_todays_closed_lift_report():
    store = MemoryStore()
    open_, closed = LiftCount(open=3, total=9), LiftCount(open=0, total=9)
    ingest(store, NOW, page(NOW, reportedDepth=30, lifts=open_))
    ingest(store, NOW + HOUR, page(NOW + HOUR, reportedDepth=0, lifts=open_))
    fields = store.now.partitions["hakubavalley"].resorts["happo-one"]
    assert fields["reportedDepth"].value == 30
    ingest(store, NOW + 2 * HOUR, page(NOW + 2 * HOUR, reportedDepth=0, lifts=closed))
    fields = store.now.partitions["hakubavalley"].resorts["happo-one"]
    assert (fields["reportedDepth"].value, fields["lifts"].value) == (0, closed)


def test_a_report_from_the_future_is_left_out():
    store = MemoryStore()
    ahead = page(NOW + 2 * HOUR, newSnow=5) | page(NOW, reportedDepth=90)
    ingest(store, NOW, ahead)
    assert list(store.now.partitions["hakubavalley"].resorts["happo-one"]) == ["reportedDepth"]


def test_a_run_that_lost_the_race_writes_nothing_and_does_not_retry():
    store = MemoryStore()
    ingest(store, NOW, page(NOW, reportedDepth=90))
    store.meanwhile = theirs = store.now.model_copy(update={"run_id": "theirs"}).model_dump_json()
    assert ingest(store, NOW + HOUR, page(NOW + HOUR, reportedDepth=91)) is Ran.CONFLICT
    assert store.latest == theirs


def test_a_rollback_holds_until_it_is_unpinned():
    store = MemoryStore()
    ingest(store, NOW, page(NOW, reportedDepth=90))
    ingest(store, NOW + HOUR, page(NOW + HOUR, reportedDepth=95))
    first = min(store.archive)
    roll_back(store, first)
    assert ingest(store, NOW + 2 * HOUR, page(NOW + 2 * HOUR, reportedDepth=96)) is Ran.PINNED
    assert (store.now.run_id, store.now.pinned, len(store.raw)) == (first, True, 3)
    unpin(store)
    assert ingest(store, NOW + 3 * HOUR, page(NOW + 3 * HOUR, reportedDepth=96)) is Ran.WROTE
    assert not store.now.pinned
    # 1 and 2 were used before it, 3 is the rollback: no version names two contents
    assert store.now.version == "hakubavalley:4"


def test_the_first_run_does_not_overwrite_a_snapshot_it_did_not_see():
    store = MemoryStore()
    ingest(store, NOW, page(NOW, reportedDepth=90))
    with pytest.raises(Conflict):
        store.switch_pointer(store.now, None)

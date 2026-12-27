# Spec: api-contract

> Status: in progress. This release is **Prepare** for snow format 2; "Agreed, not built" lists what comes later.
> Consumed by: web-app, agent-tools, pipeline, deploy. Code: `services/api/src/hakuba_api/contract.py`.

One place for what every consumer may rely on. `GET /api/contract` serves the parts a program can check.
Any change to a shape or a rule here raises `CONTRACT_VERSION`.

## Changing a format

This covers `ResortSnow`, snapshots, cached objects and API answers.

1. **Prepare.** Every reader takes the old and the new format. Only the old one is written.
2. **Bake.** Prepare is live for at least one full deploy cycle, with a deploy-complete check passed.
3. **Activate.** A pull request of its own starts writing the new format.

For snow format 2, Activate also waits for the ranking fix (a test in `services/api/tests/ranking/test_rank.py` fails
without it), a rehearsed rollback, and one whole midnight-to-morning cycle with the right output.

A rollback (deployment, snapshot pointer or PMTiles URL) may only go to a version that completed Prepare. With no such
version, a change is not activated.

| Format | Written now | Read now |
|---|---|---|
| `ResortSnow` 1: the flat fields | yes | yes |
| `ResortSnow` 2: adds `reported` and `model` | no, `SNOW_FORMAT_WRITTEN` is 1 | yes |

The snow rules below are live when Activate is deploy-complete, not before. Format 2 keeps every flat field, so a
reader of format 1 still works. A reader that wants `reported` must work without it until then.

## The quadruple

A served value is `{value, source, asOf, fetchedAt}`. A value without the other three is refused when it is built.
An unknown value is `null`, shown as "—", never 0.

`ResortSnow` (`services/api/src/hakuba_api/snow/report.py`) is defined once. Format 2 adds two halves:

| Field | Holds | `source` |
|---|---|---|
| `reported` | `reportedDepth`, `newSnow`, `lifts`, `status`, `lastNewSnow`, `lastLifts` | `hakubavalley`, `weathernews` or `surfsnow` |
| `model` | `depthAtBase`, `depthAtSummit`, `newSnowPastDay`, `temperature` | always `model`, with `provider` and `spread` |

- A missing report stays empty in `reported`, whatever `model` says. Rank and pick by `reported` only.
- `reportedDepth` is at the resort's one measuring point, named in `measurementLocation` when the page names it. No page
  says "base" or "summit".
- `lastNewSnow` and `lastLifts` hold another day's figure, for "Reported 26 Dec: 20 cm" at home. They are filled only
  while today's field is empty, and are never ranked.
- A depth of 0 is served only while the resort's lift report says it is closed. New snow of 0 is served when the
  resort published a 0 today; a blank is no report.
- `status` comes from today's lift report: `closed` when it lists every lift as closed. That is also what it says after
  the last lift of the day, so read it with its `asOf`.
- Weathernews gives its depth no time, so that depth can't be a quadruple and is not in `reported`.
- A model estimate needs its `spread` (value ± spread). One wider than `MAX_SPREAD` is left out: 50 cm of depth, 10 cm of
  new snow, 5 °C. These limits are a first choice, not measured. Today's Open-Meteo call gives no spread, so `model`
  stays empty until a source that does is added.

## How long a value may be shown

Ages count from `asOf`, the time the source reports. Midnight is 00:00 in Japan.

| Class | API | Home page | `/today` | Ranking |
|---|---|---|---|---|
| `reportedDepth` | last-known | last-known | today's report | up to 48 h old |
| `newSnow` | today's, `null` at midnight | dated last-known | today's report | today's |
| `lifts`, `status` | today's, `null` at midnight | dated last-known | today's report | today's |
| `weather` | until the hour it is for | same | same | never |
| anything not listed | today's | today's | today's | today's |

- A depth is marked stale after 48 h, and shows "—" after 7 days or once the season closes.
- An old figure is never called today's, and a missing one is never 0.
- The dated last-known figures also go after 7 days. That limit is ours, chosen to match the depth's.
- Weather is always labelled a forecast.

### What `asOf` is (checked 2026-12-27)

- **hakubavalley.com:** the update time printed on the resort's page, not our reading time.
- **Six resorts restamp by machine.** Jigatake, Sanosaka, Goryu, Tsugaike, Norikura and Cortina moved from 14:08 to 15:08
  with every value the same, and their recorded pages of 22 and 26 December carry the same minute. Their `asOf` says
  the feed runs, not that anyone measured. The other four kept their morning time.
- **Weathernews:** it prints no time. The older `asOf` for its depth is our reading time, so an old depth looks new. That
  depth is not in `reported`.

So three times are kept: `asOf` (a store's `reportedAt`), `fetchedAt` and `valueChangedAt`, when we first read this value
rather than another. Staleness goes by `asOf`, and `valueChangedAt` shows what a restamp hides. **Open:** whether a
restamp after midnight dates yesterday's snowfall today. It has to be settled before Activate.

## Error codes

`UPSTREAM_TIMEOUT`, `UPSTREAM_UNAVAILABLE`, `NOT_FOUND`, `NO_DATA`, `SERVICE_ENDED`, `OUT_OF_SCOPE`. No others.
`SERVICE_ENDED` means buses ran today and the last one has left. `NO_DATA` means there is nothing for that date.

## Service map

`services/api/src/hakuba_api/bus/service_map.py`: date → the ids of the services that run.

1. Each reviewed timetable is a service: `<season>/<routeId>/<validFrom>`, a period and its weekdays.
2. The weekly pattern fills the period. Then `data/bus/service_exceptions.json` adds or removes single dates, and wins.
   An entry is `{serviceId, date, change: "add" | "remove", source}`. The file is empty: no exception is transcribed.
3. `python -m hakuba_api.validate` stops on an orphan or duplicate service, a doubled or unknown exception, a removed
   date still active, or two services of one route on a day. A gap in a route's days is a warning.

`/api/bus/options`, `/api/bus/to-place` and `/api/bus/night` ask the map first. Only a published, reviewed timetable that
runs on that date is used; last season's is never moved onto it. The first two also say why there is no bus:

| Case | `status` | `code` | Also |
|---|---|---|---|
| No service that date | `no_service` or `awaiting_review` | `NO_DATA` | `message`, `nearestServiceDate`, `nextServiceDate` |
| The last bus from here has gone | `ok` | `SERVICE_ENDED` | `message`, `nextFirstBus` on the next service day |
| No direct bus from here at any time | `ok` | `null` | |

The 2026-27 season is 40 timetables for 37 routes (V2 has four periods), from 2026-12-12 to 2027-03-31, with no gap.

## Snapshots, by source

- A snapshot is one partition per source. Each is validated, and moves to its next version, by itself.
- A source that fails keeps its last good partition: its `asOf` stops and `/api/health` shows it `frozen`. The other
  sources move on in a new snapshot.
- The whole snapshot is refused only when sources contradict each other past the threshold, or a value is incomplete
  across partitions.
- `snapshotVersion` is all the partition versions in one text, for example `hakubavalley:12+weathernews:9`.

## Health and deploy-complete

`GET /api/health` (never cached) returns `status`, `buildId` (the deployed commit), `contractVersion`, `snapshotVersion`
and, for each source, `latestAsOf`, `partitionVersion` and `frozen`. It calls no upstream. Health and release records
are control plane: when they fail, promotion stops and serving goes on.

**A deploy is complete when all three hold.** No test result from before counts.

1. The Vercel deployment is READY and the production domain serves it.
2. Production `/api/health` reports the expected build id and snapshot version.
3. Two reads in a row agree.

`scripts/deploy_complete.py` checks exactly this, exits 1 with the reasons if not, and writes the release record.

## Agreed, not built

- **Snapshot store:** a private Vercel Blob behind `getCurrent`, `putSnapshot` and `switchPointer`.
  - `raw/{runId}` is one bundled upload per run. `snapshots/{hash}` is never overwritten. `current.json` names the current
    and the previous snapshot. When the normalised data is unchanged, neither of the last two is written.
  - The pointer is read uncached and written with `ifMatch`, so a second writer gets an error. The API reads it cached.
  - A rollback pins the pointer, or the next run would undo it. Each deploy carries a last good snapshot for an outage.
  - Until it exists `snapshotVersion` and the per-source fields are `null`, and the check is told `--snapshot none`.
- **Ranking fix, the next pull request.** Today `/api/rank` ranks a resort without a report by the model's value.
- **C5 Activate.** Format 2 written, and a source with a spread for `model`.
- **C2.** The stop and line pages (`/api/bus/stops/…`, `/api/bus/lines/…`) still pick their timetables with `season.py`.
- **C6.** The key registry with each class's limits, short negative caching (never of an upstream failure), one retry
  budget per error code, separate policies for snow and timetables and for tiles, and the codes in answers.
- **C7.** The check in the deploy job, the upgrade-downgrade test that blocks a promotion, three SLIs in each release
  record, the cold-cache drill, the traffic classes and `retryAfterSeconds`.

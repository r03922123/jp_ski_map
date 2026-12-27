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
| `reported` | `depth`, `newSnow`, `lifts`, `status` | `hakubavalley`, `weathernews` or `surfsnow` |
| `model` | `baseDepth`, `summitDepth`, `newSnowPastDay`, `temperature` | always `model`, with `provider` and `spread` |

- A missing report stays empty in `reported`, whatever `model` says. Rank and pick by `reported` only.
- A depth of 0 is served only while the resort's lift report says it is closed. New snow of 0 is served when the
  resort typed a 0 today; a blank is no report.
- `status` comes from today's lift report: `closed` when it lists every lift as closed. That is also what it says after
  the last lift of the day, so read it with its `asOf`.
- Weathernews gives its depth no time, so that depth can't be a quadruple and is not in `reported`.
- A model estimate needs its `spread` (value ± spread). One wider than `MAX_SPREAD` is left out: 50 cm of depth, 10 cm of
  new snow, 5 °C. These limits are a first choice, not measured. Today's Open-Meteo call gives no spread, so `model`
  stays empty until a source that does is added.

## What may outlive its reading

| Class | API | Home page |
|---|---|---|
| `lifts`, `status` | today-only | last-known-allowed |
| `newSnow` | today-only | today-only |
| `depth` | last-known-allowed | last-known-allowed |
| anything not listed | today-only | today-only |

- **Soft limit**, 30 minutes from `fetchedAt`, the reading rhythm. Past it a last-known value may still be shown, marked
  stale and with its `asOf`. A stale value never passes for a current one.
- **Hard limit**, the start of the next service date after `asOf`, in Japan. Past it the value is `null` and its `asOf`
  stays. So a depth is "—" from midnight until the resort's morning report.

`/today` is today-only.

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

- **Snapshot store.** Until it exists `snapshotVersion` and the per-source fields are `null`, and the check is told
  `--snapshot none`.
- **C5 Activate.** Format 2 written, a spread for `model`, and `/api/rank` without the model's values. Today it still
  ranks a resort without a report by them.
- **C2.** `/api/bus/*` still picks its timetables with `season.py`.
- **C6.** The key registry with soft and hard limits, short negative caching (never of an upstream failure), one retry
  budget per error code, separate policies for snow and timetables and for tiles, and the codes in answers.
- **C7.** The check in the deploy job, the upgrade-downgrade test that blocks a promotion, three SLIs in each release
  record, the cold-cache drill, the traffic classes and `retryAfterSeconds`.

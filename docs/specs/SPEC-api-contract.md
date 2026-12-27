# Spec: api-contract

> Status: in progress. The shapes and rules below are in the code; each "Not yet" is a later PR.
> Consumed by: web-app, agent-tools, pipeline, deploy. Code: `services/api/src/hakuba_api/contract.py`.

One place for what every consumer may rely on. `GET /api/contract` serves the parts a program can check.
Any change to a shape or a rule here raises `CONTRACT_VERSION`.

## The quadruple

A served value is `{value, source, asOf, fetchedAt}`. A value without the other three is refused when it is built.
An unknown value is `null`, shown as "—", never 0.

`ResortSnow` (`services/api/src/hakuba_api/snow/report.py`) is defined once and holds two halves:

| Field | Holds | `source` |
|---|---|---|
| `reported` | `depth`, `newSnow`, `lifts`, `status` | `hakubavalley`, `weathernews` or `surfsnow` |
| `model` | `baseDepth`, `summitDepth`, `newSnowPastDay`, `temperature` | always `model`, with its `provider` |

- A missing report stays empty in `reported`, whatever `model` says. Rank by `reported` only.
- A depth of 0 is served only while the resort's lift report says it is closed. New snow of 0 is served when the
  resort typed a 0 today; a blank is no report.
- `status` comes from today's lift report: `closed` when it lists every lift as closed. That is also what it says after
  the last lift of the day, so read it with its `asOf`.
- Weathernews gives its depth no time, so that depth can't be a quadruple and is not in `reported`.

**Older fields.** `newSnowCm`, `summitDepthCm` and the other flat fields stay as they were. `newSnowCm` still falls back
to the model, named in `newSnowSource`. Move to `reported` and `model`; the flat fields go when nobody reads them.

## What may outlive its day

| Class | API | Home page |
|---|---|---|
| `lifts`, `status` | today-only | last-known-allowed |
| `newSnow` | today-only | today-only |
| `depth` | last-known-allowed | last-known-allowed |
| anything not listed | today-only | today-only |

Today is the date in Japan. Out of its day, a today-only value is `null`, and that is not an error. A last-known value
always carries its source and `asOf`, and is marked stale after `staleAfterS` (24 h). `/today` is today-only for lifts.

## Error codes

`UPSTREAM_TIMEOUT`, `UPSTREAM_UNAVAILABLE`, `NOT_FOUND`, `NO_DATA`, `SERVICE_ENDED`, `OUT_OF_SCOPE`. No others.
`SERVICE_ENDED` means buses ran today and the last one has left. `NO_DATA` means there is nothing for that date.

## Service map

`services/api/src/hakuba_api/bus/service_map.py`: date → the ids of the services that run.

1. Each reviewed timetable is a service: `<season>/<routeId>/<validFrom>`, a period and its weekdays.
2. The weekly pattern fills the period. Then `data/bus/service_exceptions.json` adds or removes single dates, and wins.
   An entry is `{serviceId, date, change: "add" | "remove", source}`. The file is empty: the operator has announced none.
3. `python -m hakuba_api.validate` stops on an orphan or duplicate service, a doubled or unknown exception, a removed
   date still active, or two services of one route on a day. A gap in a route's days is a warning.

The 2026-27 season is 40 timetables for 37 routes (V2 has four periods), from 2026-12-12 to 2027-03-31, with no gap.

## Health and deploy-complete

`GET /api/health` (never cached) returns `status`, `buildId` (the deployed commit), `contractVersion`,
`snapshotVersion` and each source's `latestAsOf`. It calls no upstream.

**A deploy is complete when all three hold.** No test result from before counts.

1. The Vercel deployment is READY and the production domain serves it.
2. Production `/api/health` reports the expected build id and snapshot version.
3. Two reads in a row agree.

`scripts/deploy_complete.py` checks exactly this, exits 1 with the reasons if not, and writes the release record.

## Not yet

- **Snapshot store.** `snapshotVersion` and `latestAsOf` are `null` until snow has a store, so the check is told
  `--snapshot none` until then.
- **Service map in use.** `/api/bus/*` still picks its timetables with `season.py`.
- **Error codes in answers.** Failures still carry the older `error` names only.
- **Ranking.** `/api/rank` still ranks a resort without a report by the model's value.
- **CI.** The deploy job doesn't run `deploy_complete.py` yet.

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

For snow format 2, Activate also needs the ranking tests green (one in `services/api/tests/ranking/test_rank.py` fails if a
model's value ranks a resort), a rehearsed rollback, and one whole midnight-to-morning cycle with the right output.

A rollback (deployment, snapshot pointer or PMTiles URL) may only go to a version that completed Prepare. With no such
version, a change is not activated.

| Format | Written now | Read now |
|---|---|---|
| `ResortSnow` 1: the flat fields | yes | yes |
| `ResortSnow` 2: adds `reported` and `model` | no, `SNOW_FORMAT_WRITTEN` is 1 | yes |

The snow rules below are live when Activate is deploy-complete, not before. Format 2 keeps every flat field, so a
reader of format 1 still works. A reader that wants `reported` must work without it until then.

## The quadruple

A served value is `{value, source, asOf, fetchedAt}`. A value without its source or `fetchedAt` is refused when it is
built. `asOf` is `null` where the source prints no time, and is never filled from `fetchedAt`.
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
- `status` comes from today's lift report: `closed` when it lists every lift as closed, `null` when none runs but one is
  on `HOLD` or `STAND BY`. `closed` is also what it says after
  the last lift of the day, so read it with its `asOf`.
- Weathernews gives its depth no time: `asOf` is `null`. The older flat `asOf` still holds our reading time there.
- A model estimate needs its `spread` (value ± spread). One wider than `MAX_SPREAD` is left out: 50 cm of depth, 10 cm of
  new snow, 5 °C. These limits are a first choice, not measured. Today's Open-Meteo call gives no spread, so `model`
  stays empty until a source that does is added.

## How long a value may be shown

Ages count from `asOf`, the time the source reports, or from `fetchedAt` where it is `null`. Midnight is 00:00 in Japan.

| Class | API | Home page | `/today` | Ranking |
|---|---|---|---|---|
| `reportedDepth` | last-known | last-known | today's report | up to 48 h old |
| `newSnow` | today's, `null` at midnight | dated last-known | today's report | today's |
| `lifts`, `status` | today's, `null` at midnight | dated last-known | today's report | today's |
| `weather` | until the hour it is for | same | same | never |
| anything not listed | today's | today's | today's | today's |

- Each limit is a named constant in `contract.py`, and served by `/api/contract`:

  | Since | Longer than | Shows |
  |---|---|---|
  | `fetchedAt` | 12 h | "Not checked since {time}" |
  | `asOf` | 48 h | "Old report" |
  | `asOf` | 7 days, or the season closed (not built) | "—" |
  | `valueChangedAt` | 72 h | "unchanged since {date}": plain text only, never a badge, a drop or a move in a ranking |

- A depth with no time of its own is shown but not ranked.
- An old figure is never called today's, and a missing one is never 0.
- The dated last-known figures also go after 7 days. That limit is ours, chosen to match the depth's.
- Weather is always labelled a forecast.

### What `asOf` is (checked 2026-12-27)

- **hakubavalley.com:** the update time printed on the resort's page, not our reading time.
- **Six resorts restamp by machine.** Jigatake, Sanosaka, Goryu, Tsugaike, Norikura and Cortina moved from 14:08 to 15:08
  with every value the same, and their recorded pages of 22 and 26 December carry the same minute. Their `asOf` says
  the feed runs, not that anyone measured. The other four kept their morning time.
- **Weathernews:** it prints no time. The older flat `asOf` for its depth is our reading time, so an old depth looks new.

So three times are kept: `asOf` (a store's `reportedAt`), `fetchedAt` and `valueChangedAt`, when we first read this value
rather than another. `valueChangedAt` shows what a restamp hides.

**The cutoffs.** These six are marked `restamps` in `snow/reported.py`. A figure stamped before its cutoff is `null`:

| Figure | Resorts | Counts as today's from (Japan) |
|---|---|---|
| New snow | Cortina, Jigatake, Sanosaka | 08:00 |
| New snow | Goryu, Norikura, Tsugaike, and any resort added later | 10:00 |
| Lifts, `status` | all six | 08:00 |

New snow above 0 stamped earlier is logged with its resort, amount and time. The depth stands until the next one.

**Evidence: ten readings on 28 December 2026, from 00:21 to 10:27 in Japan.** The cutoff was 06:00 until then, and too
early: at 06:08 all six still carried yesterday's snowfall.

| Resort | Yesterday's snowfall | First sign of the new day |
|---|---|---|
| Cortina | 10 cm | 06:45: 5 cm |
| Jigatake | 0 cm | 07:14: the weather only |
| Sanosaka | 0 cm | 07:35: 3 cm |
| Norikura | 5 cm | 09:32: 0 cm |
| Goryu | 1 cm | between 09:57 and the 10:08 stamp: 3 cm |
| Tsugaike | 5 cm | none by 10:27 |

- **The machine stamps at :08 or :09 past the hour.** Other minutes look like an update by hand, and the next hourly stamp
  hides them.
- **Lifts move on their own**, from "CLOSED" to "STAND BY" to "OPEN". By 08:08 five of the six showed the new day's.
  Jigatake's never changed, so only its 07:14 update speaks for it.
- **Limits:** this is one morning. A resort that updates late still shows yesterday's figure after its cutoff, and two days
  with the same snowfall look like no update. `valueChangedAt` needs the snapshot store.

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

An `at` without a time zone is Hakuba's time, whatever zone the server runs in.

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
- A depth over 100 cm away from the last one is held until a second reading agrees. The limit is a first choice.
- A rollback gives its partitions new versions, so one version never names two contents.
- `snapshotVersion` is all the partition versions in one text, for example `hakubavalley:12+weathernews:9`.

## Health and deploy-complete

`GET /api/health` (never cached) returns `status`, `buildId` (the deployed commit), `contractVersion`, `snapshotVersion`
and, for each source, `latestAsOf`, `partitionVersion` and `frozen`. It calls no upstream. Health and release records
are control plane: when they fail, promotion stops and serving goes on.

**A deploy is complete when all three hold.** No test result from before counts.

1. The Vercel deployment is READY and the production domain serves it.
2. Production `/api/health` reports the expected build id and snapshot version.
3. Two reads in a row agree.

`scripts/deploy_complete.py` checks exactly this, exits 1 with the reasons if not, and writes the release record. CI's
deploy job runs it after every promotion ([SPEC-deploy](SPEC-deploy.md), "Release gate").

## Cross-check

`python -m hakuba_api.snow.crosscheck <origin> <state file>` compares depth, new snow and lifts as production serves
them with the resorts' own pages. `.github/workflows/snow-cross-check.yml` runs it hourly from 05:41 to 20:41 JST:
the pages restamp near :08, and production reads them again from :30.
It compares production with its source, not two sources with each other: Weathernews and SURF&SNOW print no time, so
nothing would ever be comparable. Both sides use one parser, so this finds a stale or wrong answer, not a parsing error.

- **Comparable:** read in the same half-hour window, both `asOf` on one day in Japan and at most 90 minutes apart. If
  not, or if the page changed after production read it, a difference is INCONCLUSIVE, with the reason.
- **PASS:** equal. **First mismatch:** INCONCLUSIVE, "unconfirmed mismatch". **FAIL:** the same field differs again on the next
  run that can compare it. Only a pass clears a mismatch.
- A failed field alerts once, until it passes again. A resort with no pass for 48 h alerts at most once a day.
- Every run prints its counts with their reasons. An alert is a failed run, which emails the repo's owner.
- When the snapshot store exists, a failed field also keeps its last good value.

## Caches

`services/api/src/hakuba_api/cache_keys.py` lists every cache: what its key holds, what makes an entry wrong, its longest life and
its owner. A cache in memory or a shared `Cache-Control` takes its name and limit from there, so an unlisted one fails at import.
`services/api/tests/test_cache_keys.py` also fails on a `public` header written by hand, or a service worker cache that isn't listed.

- Requests that miss the same address or Photon key together ask once. If that fails, all of them fail and nothing is kept.
- An upstream failure is never cached as an answer. An answer that found nothing is kept 10 minutes, not a day.
- A deploy starts with empty caches in memory. The CDN's copies are tied to their deployment.

## Agreed, not built

- **Snapshot store:** a private Vercel Blob behind `getCurrent`, `putSnapshot` and `switchPointer`. One run, the rollback and
  the pin are written and tested in `snow/snapshot.py` against a store in memory. The Blob store itself, reading the sources
  into a run, its schedule and the API reading `latest.json` are not.
  - At most 16 runs a day, hourly from 05:00 to 20:00 JST, from production only. The free plan allows 2,000 writes a month;
    this takes about 1,488.
  - `raw/{runId}.json.gz` is one bundle per run, deleted after 90 days. `runId` is the UTC time to the second.
  - `latest.json` is what the API reads. Every successful run writes it, from each source's last good values, with
    `ifMatch` on the ETag of an uncached read. On a conflict the run logs it and stops, without a retry.
  - `snapshots/{runId}.json` is the archive, never overwritten. It is written when a value changed, not for new
    timestamps alone.
  - Rollback copies an archived snapshot into `latest.json` with `pinned: true`. A run that finds it pinned stops after
    its raw upload. Unpinning is by hand.
  - The API reads `latest.json` cached, then falls back to its copy in memory, then to the snapshot shipped with the deploy.
  - Never browse or upload in the Vercel dashboard: that spends the same writes.
  - Until it exists `snapshotVersion` and the per-source fields are `null`, and the check is told `--snapshot none`.
- **C5 Activate.** Format 2 written, and a source with a spread for `model`.
- **C2.** The stop and line pages (`/api/bus/stops/…`, `/api/bus/lines/…`) still pick their timetables with `season.py`.
- **C6.** The snapshot's version in the keys, once it exists; one retry budget per error code; the index's build id and the
  codes in answers.
- **C7.** The upgrade-downgrade test that blocks a promotion, three SLIs in each release
  record, the cold-cache drill, the traffic classes and `retryAfterSeconds`.

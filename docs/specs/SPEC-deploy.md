# Spec: deploy

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: every server module (it hosts them). Consumed by: friends' browsers.
> Added 2026-10-31 (v1.5); Phase B replaced 2026-11-09 (v1.6). Decisions: zero cost; **Phase A** =
> this Mac + Tailscale Funnel now, **Phase B** = Vercel Hobby, with Valhalla inside the API, when it must stay up
> while the Mac is off. Oracle is now a fallback, under "If Vercel is a no-go".
> Research: 5 agents + 1 reviewer checked official pricing pages on 2026-10-31 (summary under "Evidence";
> Phase B has its own Evidence, checked 2026-11-09).
> **Status 2026-11-11:** Phase B is live on Vercel and passed every no-go row of Checkpoint S. Two
> non-blocking rows are only partly met: warm latency was measured from home Wi-Fi, not a phone
> network, and the Mac standby was only partly rehearsed (results under "Probe P and Checkpoint S"). Funnel stays on until friends have moved their saved lists; the owner turns it off.
> **Status 2026-11-13:** at the owner's word, Funnel is off and the Mac standby and its Valhalla container are stopped;
> production runs on Vercel only, now with the MCP service (SPEC-agent-tools v2). Criterion 2 is still the owner's check.
> **Accepted 2026-11-23, live 2026-11-24:** Phase C deploys each green merge to main from CI (ADR-0009). The first CI deploy promoted `1d02c8b`. Deploy by hand only for a hotfix or while the job is paused.

## Objective
Let the author's friends open the planner from their own phones, over HTTPS (needed for GPS),
at a stable URL, for **$0**, with no account that can bill without the author choosing it.
Success: a friend on mobile data opens the URL, searches a hotel, and gets bus, drive and walk results.
Navigation (pilot) works on their iPhone.

Not a commercial product: no ads, payments or affiliate links. Several free terms depend on this
(Vercel Hobby, Open-Meteo, Tailscale Personal).

## Architecture

```
friend's phone ──HTTPS──▶ Tailscale Funnel (https://hakuba-map.<tailnet>.ts.net, TLS by Tailscale)
                              │ only port 443 → localhost:3000
                              ▼
                     Next.js production server (next start, :3000)
                              │ rewrite /api/* (same origin, no CORS)
                              ▼
                     FastAPI (uvicorn, 127.0.0.1:8011) ──▶ Photon, Open-Meteo, maps.app.goo.gl (HEAD)
                              │
                              ▼
                     Valhalla (docker, 127.0.0.1:8002), Hakuba-only tiles (5.7 MB, ~65 MB RAM)
```
Map tiles come straight from OpenFreeMap to the browser, so they never touch our server.

### Phase A: this Mac
- **Production build, not the dev server.** `next build && next start`. The dev server is slow,
  shows the dev overlay, and turns on the dev-only `?simulate` path.
- **One public port.** Funnel publishes only `:3000`. The API binds `127.0.0.1:8011`. Valhalla's
  docker port is bound to `127.0.0.1:8002` (`infra/docker-compose.yml`).
- **The machine name is in the URL.** Rename the Mac in Tailscale to `hakuba-map` before turning Funnel
  on, so the URL doesn't include the owner's name.
- **Kill switch:** `tailscale funnel --https=443 off` takes the site offline at once, with nothing
  else to undo. Taking the site down is the rollback.
- **Uptime is the Mac's uptime.** The site is down while the Mac sleeps, reboots, or is offline. The author
  changes the energy settings (Claude doesn't change system settings).
- A script, `scripts/serve-public.sh`, starts the three services on their own ports (API :8011,
  web :3000, so the dev servers keep running beside them), checks `/api/health` *through the web
  rewrite*, and only then, with `--funnel`, turns Funnel on. `--stop` turns Funnel off first.

### Phase B: Vercel Hobby (v1.6, after Phase A is live)
Decision and alternatives: [ADR-0006](../adr/0006-vercel-phase-b.md).

#### Objective
Keep the planner up while the owner's MacBook is closed, for **$0**, for the owner and friends
(ADR-0005: friends only this season). Success is the Phase A test with the Mac out of the path: a
friend on mobile data opens the URL, searches a hotel, gets bus, drive and walk results, and
navigation works on their iPhone.

#### Assumptions (correct these before building)
1. Friends move to one new link. A Funnel link can't outlive the Mac.
2. A cold first route may take up to 5 s. Warm requests stay under 500 ms.
3. Non-commercial stays true: no ads, payments or affiliate links (Vercel Hobby requires it).
4. A beta Vercel feature (Services) is acceptable for a friends-only app.
5. Up to 1,000 app sessions a month (about 10 people, 3 sessions a day). Used only for the usage check.

#### Architecture
```
friend's phone ──HTTPS──▶ Vercel (https://<project>.vercel.app, region hnd1)
                            ├─ /api/* ─▶ service "api": FastAPI as one Python Function
                            │              └─ pyvalhalla Actor, in process, Hakuba tiles (read-only)
                            └─ /*     ─▶ service "web": Next.js
```
Map tiles still go straight from OpenFreeMap to the browser. Photon, Open-Meteo and Google short
links are still called only from the API. Valhalla is no longer a network service in production.

```jsonc
// vercel.json. Shape from the Services docs, with the project's Root Directory at the repo root.
// `services` needs no manual Framework Preset change: S0 ran this shape on a minimal app, and
// Checkpoint S on the real app (the linked project's preset reads "Services").
{
  "regions": ["hnd1"],
  "git": { "deploymentEnabled": false },   // deploys are explicit: see scripts/deploy-vercel.sh
  "services": {
    "web": { "root": "apps/web/" },
    "api": {
      "root": "services/api/",
      "entrypoint": "src.hakuba_api.main:app",
      "headers": [{ "source": "/(.*)",
                    "headers": [{ "key": "X-Content-Type-Options", "value": "nosniff" }] }]
    }
  },
  "rewrites": [
    { "source": "/api/(.*)", "destination": { "service": "api" } },
    { "source": "/(.*)", "destination": { "service": "web" } }
  ]
}
```

#### Tech stack
Next.js 16.4 (pnpm 12, pinned), FastAPI on Python 3.12 (uv), `pyvalhalla==3.9.1` (MIT, same version
as the Valhalla image in `infra/docker-compose.yml`), Vercel Hobby with Services (beta), Fluid compute.

#### Stages
**Start:** now, as a recorded exception to the takeover order (owner, 2026-11-09; ADR-0006). Phase A
on the Mac keeps serving until cutover.

1. **Probe P, before any repo change.** A throwaway project outside the repo: one FastAPI file,
   `pyvalhalla`, `valhalla_tiles.tar`, one route. Every big unknown is on Vercel, and this costs little.
   Passed 2026-11-09, as did probe S0, which ran the `services` config on a minimal Next.js app and
   FastAPI package. Results under Evidence.
2. **Repo changes** below, each a small PR.
3. **Checkpoint S** on a protected preview deployment.
4. **Cutover**, only after the owner's OK.

#### Changes to the repo
1. **In-process routing behind the existing seam.** `ValhallaClient._post` picks its backend:
   `VALHALLA_TILES` set → in process; otherwise HTTP to `VALHALLA_URL`. **The HTTP backend stays
   permanently**, because the Mac is the standby. `/route` → `actor.route`,
   `/sources_to_targets` → `actor.matrix`.
2. **Actor config is exactly** `get_config(tile_extract=<tar>, tile_dir="", verbose=False)`. It needs
   only the tar and turns logging off.
3. **One engine per process, built under a module-level lock.** `get_valhalla()` builds a new client
   per request today (`routing/router.py:17`), and `functools.cache` may run its function twice when
   threads race, so it can't be relied on here.
4. **Every Actor call holds one lock.** A shared Actor crashes the process under threads (Evidence),
   and FastAPI runs our sync endpoints on a thread pool. Waiting for the lock is bounded to 10 s, then
   `RoutingUnavailableError`. The C++ call itself can't be interrupted, so request size must be bounded.
5. **Bound `/api/matrix`.** `MatrixRequest.targets` is unbounded today (`routing/router.py:69`), and
   the web app doesn't call this endpoint. Add `max_length=25`, matching `/route/path`.
6. **Errors keep their meaning.** `ValhallaError` with `http_code == 400` → `NoRouteError`. Any other
   exception from the binding, or from building the Actor → `RoutingUnavailableError`. A damaged tar
   doesn't fail the build: an empty or junk file answers every route with `NoRouteError`, and a
   truncated one segfaults the process on the first route (reproduced 2026-11-09). The hash check
   in item 8 is the only guard, so it must land before any deploy.
7. **`services/api/src/hakuba_api/common.py`** (`data_dir`): resolve the repo root lazily. A module-level `parents[…]` raises
   `IndexError` on a shallow deployment path, even when `HAKUBA_DATA_DIR` is set.
8. **`scripts/deploy-vercel.sh [--prod]`** is the only way to deploy:
   - `git archive HEAD` into a temp folder, so only committed files are uploaded. `.ux-evidence`,
     `infra/valhalla/custom_files`, `.run` and `.env` can't leave the machine.
   - Copy the local `infra/valhalla/custom_files/hakuba/valhalla_tiles.tar` in after checking it against
     `infra/valhalla/hakuba-tiles.sha256`, which this work commits (it doesn't exist yet). A missing file or wrong hash stops the deploy.
   - Copy the runtime data next to the API and fail if any is missing: `resorts.json`,
     `bus_stops.json`, `bus/timetables/**`, `bus/sources.json`, `lodging_osm.json`,
     `lodging_overture.json` (`poi_osm.json` until ADR-0010, `crowd_periods.json` until ADR-0011). `data/bus/raw` and
     `stop_evidence.json` aren't needed at runtime and stay out.
   - Bind the temp folder to the linked project, by copying `.vercel/project.json` or setting
     `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`. A `git archive` holds no link, and an unlinked folder is
     how Probe P created a new project. Stop if the link is missing; never let the CLI create a project.
   - Print the commit it deploys, then run `vercel deploy --environment preview`, or
     `vercel deploy --prod` only with `--prod`. Without the flag, a new project's first deploy goes to
     production, as it did at Probe P.
   - **A new project's first deploy can't be a preview.** On 2026-11-10 Vercel refused
     `--environment preview` with `first_deployment_production` ("a project's first deployment is
     assigned to Production"), so the script stopped and nothing deployed. The first deploy went to
     Production with `--prod`, with the owner's prior OK. Later previews work as written.
9. **Environment**, set for Preview and Production. The `api` service root is `/var/task` in the
   Function, so the script's `services/api/data` and `services/api/tiles` land there.
   - `PUBLIC_URL`: the production URL, used in the upstream User-Agent.
   - `TRUSTED_PROXY_HOPS=1`: Vercel overwrites `X-Forwarded-For` with the client address.
   - `VALHALLA_TILES=/var/task/tiles/valhalla_tiles.tar`, `HAKUBA_DATA_DIR=/var/task/data`.
   - `PYTHONPATH=/var/task/src`. Until 2026-11-26 the bundle was about 324 MB, over the Python
     builder's standard size, so Vercel installed the dependencies at cold start and not the
     project itself. Without this, `from hakuba_api...` failed with `ModuleNotFoundError` and every
     `/api` call returned 500 (`FUNCTION_INVOCATION_FAILED`). It stays: the script now puts the
     slim `valhalla` package under `src/` ("Valhalla's share of the cold start").
10. **Production smoke suite**, `apps/web/e2e-prod/` with its own Playwright config: no local servers,
    `PROD_URL` and a protection-bypass header from the environment, about 5 tests (headers, search,
    bus, drive, walk). The existing suite assumes `127.0.0.1:8010` and dev-only hooks, and hundreds of
    tests from one IP would hit the per-client limit.
11. **Phone map credits, before cutover.** Done in PR #38 (`tasks/todo.md` J10): phones are this
    spec's audience, and the credits now clear the collapsed sheet. J10 lists the known limits.

#### Code style
```python
class InProcessEngine:
    """One Actor, one call at a time: the binding drops the GIL, and concurrent calls crash."""

    def post(self, path: str, body: dict[str, Any]) -> Any:
        if not self._lock.acquire(timeout=self._wait_s):
            raise RoutingUnavailableError("routing busy")
        try:
            return self._call[path](body)
        except ValhallaError as e:
            if e.http_code == 400:
                raise NoRouteError(e.message) from e
            raise RoutingUnavailableError(str(e)) from e
        except Exception as e:  # the binding can raise other C++ errors
            raise RoutingUnavailableError(str(e)) from e
        finally:
            self._lock.release()
```

#### Accepted limits and runbook
- **In-memory state is per instance.** `Limits` and the snow, Photon and POI caches reset on a new
  instance. Upstream budgets and the per-client limit become best effort, for friends only. A public
  launch must move them to shared storage first. Open-Meteo's daily limit applies to a shared IP.
- **Quota lock-out.** Over a Hobby allotment, Functions stop and visitors get an error until the
  30-day window passes, with no bill. It covers both services, so the whole site. Before each trip,
  run `vercel billing usage`. Standby: on the Mac, `scripts/serve-public.sh --funnel`, then send
  friends that link. **If this happens during a trip with the Mac off at home, the site stays down.**
  The owner accepts that, or brings the Mac and a stable network.
- **Saved data doesn't move by itself.** `localStorage` is per origin. Saved lists move with the
  existing Share list link (`#import=`, SPEC-saved-places). Rider settings and recent searches start
  empty unless the build finds an existing link for them. Falling back to Funnel returns to the old
  origin's data.
- **Rollback reaches only the previous deployment**, and it stops domains auto-assigning until
  `vercel promote <deployment>` is run. Right after `vercel rollback`, run
  `gh variable set DEPLOY_PAUSED --body true`, or the next green push to main promotes past the
  rollback (Phase C). Delete the variable once the fix is on main, then push or deploy by hand:
  the fix's own run was skipped while paused.
- **Kill switch:** publish a firewall rule that denies path prefix `/` (`vercel firewall rules add`,
  then `vercel firewall publish`); the site answers 403 within seconds. Remove the rule and publish
  again to undo. `vercel project pause` also works, but only typed by a person in a terminal.

#### Commands
```bash
uv run pytest                                  # services/api; the fake-Actor tests run in CI
uv run pytest -m live                          # needs local tiles and Valhalla
scripts/deploy-vercel.sh                       # protected preview
scripts/deploy-vercel.sh --prod                # production; say so in the report
PROD_URL=https://<url> pnpm exec playwright test -c e2e-prod/playwright.config.ts   # apps/web
vercel billing usage --since 30d --group-by project
```

#### Testing
| What | How |
|---|---|
| Calls are serialized | unit, CI: a fake Actor records overlap; 8 threads → max overlap 1 |
| One engine | unit, CI: concurrent first calls build exactly one engine |
| Lock timeout and error mapping | unit, CI: fake Actor blocks or raises; assert the two error types |
| Matrix bound | unit, CI: 26 targets → 422 |
| Same answers as the server | `live`: a seeded request generator in the repo, 100 mixed + 20 `/route/path` (through points and `stop_at_points`) + 5 error cases, using the tar-only config. Every field exact, except a matrix cell's `cost` within 0.01 (measured differences reach 0.002; the API never reads it) |
| Real threads | `live`: real Actor, 40 threads, 2000 requests, 0 wrong, no crash |
| Deploy script | shell test: a missing data file, wrong hash or missing project link stops it; without `--prod` the command carries `--environment preview` |

#### Probe P and Checkpoint S
A **config mistake** (a path, a preset, a missing variable) is fixed and retried. A **platform no-go**
is marked below; it stops the work and returns to the owner. Use a protection-bypass header or
`vercel curl` for previews. A temporary `x-boot-id` response header on the preview tells instances apart.

| Stage | Check | Pass | No-go? |
|---|---|---|---|
| P | Wheel and tiles load on Vercel | one route returns, parsed `Route` equals the Mac's within 1 s and 10 m | **yes** |
| P | Cold start | new `x-boot-id` on the first `/api/route` after 10 idle minutes: median of 5 ≤ 5 s | **yes** |
| P | Region | function segment of `x-vercel-id` on an `/api` response is `hnd1` | **yes** |
| S | Services serve one origin | `/` and `/api/health` 200 | **yes** |
| S | Entrypoint and `src/` layout | API starts with `src.hakuba_api.main:app` (passed at S0 on a minimal package), or a documented adapter file makes it start | no |
| S | Data reached the Function | resort list, a bus query, lodging count equal to local | no |
| S | Real API cold start | full API and data, new `x-boot-id` on the first `/api/route` after 10 idle minutes: median of 5 ≤ 5 s | no; if over, report to the owner and leave the limit as it is |
| S | Warm latency | median of 20 ≤ 500 ms from the owner's phone network | no |
| S | Concurrency | 40 parallel routes: 0 failures, one `x-boot-id` per instance throughout | **yes** |
| S | Client IP | with a forged `X-Forwarded-For`, on one `x-boot-id`, the limiter counts the real client | no |
| S | Upstreams from Vercel | Photon, Open-Meteo and a Google short link answer | no |
| S | Abuse bound | a Vercel firewall rate rule on `/api/*` exists, if Hobby allows it; otherwise record that | no |
| S | Kill switch | tried once: deployment protection on all deployments makes the site unreachable, or another named method | no |
| S | Phone map credits | a screenshot at iPhone size shows the credits above the collapsed sheet (PR #38 ran no WebKit or real iPhone) | no |
| S | Mac standby rehearsed | after the code change, `serve-public.sh` serves routes over HTTP | no |

**Checkpoint S results, 2026-11-10/11**, on a protected preview of `6119204` (main after PR #47)
plus a temporary `x-boot-id` and `x-client-key` header that never reached `main`:

| Check | Result |
|---|---|
| Services serve one origin | Pass: `/` 200, `/api/health` 200, `x-vercel-id` `hkg1::hnd1::…` |
| Entrypoint and `src/` layout | Pass with `PYTHONPATH=/var/task/src` (Phase B Changes item 9). Without it, 500 on every `/api` call |
| Data reached the Function | Pass: `/api/resorts` (10), a bus query at a fixed time, and lodging in one bbox (746) equal the local API byte for byte |
| Real API cold start | Pass, with little room: 5 new instances after 10 idle minutes each, 4.75 / 4.85 / 4.63 / 4.62 / 5.19 s, median 4.75 s |
| Warm latency | Pass from the owner's home network on the Mac (not a phone network): median 161 ms of 20, max 224 ms |
| Concurrency | Pass: 40 parallel routes, 40 OK, 11 instances each with one `x-boot-id` |
| Client IP | Pass: with `X-Forwarded-For: 6.6.6.6` the limiter's key stayed the real client address, on one instance |
| Upstreams from Vercel | Pass: Photon 4 results, Open-Meteo 10, a Google short link 1 |
| Abuse bound | Pass: Hobby allows a firewall rate rule. Live: `/api/` prefix, 300 requests per 60 s per IP (above the app's own 120 burst) |
| Kill switch | Pass with a firewall rule: a deny rule on path prefix `/`, published, made `/` and `/api` answer 403 within about 8 s; removing it restored 200. `vercel project pause` needs a person to type the project name in a terminal |
| Phone map credits | Pass in WebKit with iPhone 15 emulation: the credits box sits at y 289–353 of 659 px, above the collapsed sheet, and nothing covers it. Not checked on a real iPhone |
| Mac standby rehearsed | Partly: the new API with `VALHALLA_URL=http://127.0.0.1:8002` served `/api/route` 200 from a worktree. `serve-public.sh` itself wasn't run, because the main checkout was in use by another session and serves friends |

#### Success criteria
1. Probe P and Checkpoint S pass.
2. With the Mac's lid closed, the live check in Objective passes from a phone on mobile data.
3. `uv run pytest`, CI (`api`, `web`) and the production smoke suite are green.
4. After 30 scripted sessions, usage per session × 1,000 sessions stays under 50% of every Hobby allotment.
5. Funnel is turned off only after 1 to 4 hold, and `SPEC-deploy.md`, `docs/ARCHITECTURE.md` and the
   project `CLAUDE.md` describe the new setup.

#### Boundaries
- **Always:** deploy only through the script, run by the CI `deploy` job or by hand (Phase C); hold
  the lock around every Actor call; keep the HTTP
  backend; verify the tile hash; keep the map and data credits visible.
- **Ask first:** creating the Vercel account or linking the project (the owner does this); the real
  project's first deploy; adding the `pyvalhalla` dependency; turning Funnel off; sending friends the new link;
  upgrading to Pro or adding a card (the owner does this; give the cost, its source and how it stays capped).
- **Never:** call one Actor from two threads without the lock; commit tiles, or publish them anywhere
  other than a `tiles-<hash>` release with the ODbL notice (Phase C); make the app
  commercial on Hobby; serve the dev server publicly.

#### If Vercel is a no-go
Stay on Phase A (the Mac) and reopen the choice with the owner. The candidates are the Oracle section
kept below, then AWS Lightsail at $7 a month, which needs the owner's OK (CLAUDE.md spend rule).

**Oracle Always Free VM (the v1.5 plan, not built):**
- One Ampere A1 VM in the home region (Tokyo or Osaka if capacity allows), run with Docker Compose:
  `web` (Next standalone), `api`, `valhalla` (tiles built in). HTTPS through Tailscale Funnel on the
  VM, so no inbound ports are open, or Caddy + Let's Encrypt on a free DuckDNS name.
- **Size the VM to the stack (1 OCPU / 2–3 GB).** Oracle reclaims a VM whose CPU, network *and* memory
  all stay under 20% for 7 days. The stack uses ~0.5 GB, so a small VM keeps memory above 20%. It also
  stays far under the 2 OCPU / 12 GB free limit, so the trial-end rule (A1 over the limit → disabled)
  can't apply.
- Never upgrade to Pay As You Go. A free-tier account is never upgraded automatically.
- To be detailed in v1.5.1 once Phase A has run for a while (image build path depends on repo visibility; see [ADR-0005](../adr/0005-repo-visibility.md)).

#### Evidence (checked 2026-11-09)
| Claim | Source |
|---|---|
| Tar-only config matches the server: 120 of 120 identical, 5 of 5 error codes equal, all `http_code` 400 | Local run 2026-11-09, macOS arm64, Hakuba tiles |
| Cold cost: import 107 ms, Actor 6.5 ms, first route 95 ms (medians of 10; first run 0.9 s) | Local run, machine load 9–18 on 8 cores |
| Memory about 106 MB after 100 requests; installed package 81 MB on macOS | Local run |
| Shared Actor: 4 of 4 runs with 8 or 40 threads crashed; with a lock 0 wrong of 2000 | Local run |
| A 1,900-target matrix took 23 CPU-seconds and 949 MB | Fresh-eyes reviewer's run, same setup |
| Binding releases the GIL per call | `src/bindings/python/src/actor.cc`, github.com/valhalla/valhalla |
| Linux x86_64 and aarch64 wheels exist, Python 3.12+ | pypi.org/project/pyvalhalla |
| Services: beta, all plans, internal unless rewritten; `/api/x` arrives as `/api/x` | vercel.com/docs/services, /services/routing |
| Python 500 MB bundle, Hobby 2 GB / 300 s, 30-day lock, 4 CPU-hrs, 360 GB-hrs | vercel.com/docs/functions/limitations, /plans/hobby |
| `X-Forwarded-For` overwritten by Vercel | vercel.com/docs/headers/request-headers |
| Rollback: previous deployment only; undo with `vercel promote` | vercel.com/docs/instant-rollback |
| Probe P: route equals the Mac's (0 s, 0 m); function in `hnd1`; cold start median of 5 is 3.62 s (3.52 to 3.93) | Vercel preview, 2026-11-09 |
| Of that cold start, `import valhalla` is 66 ms and the Actor build 20 ms (medians of 5). The other 3.5 s wasn't broken down. The real API adds dependencies and data, with 1.4 s of room | Same run |
| The whole Linux bundle is 272 MB (`pyvalhalla` alone was 81 MB on macOS). That is above the Python builder's 225 MB threshold, so packages may install at cold start, into 500 MB of ephemeral storage. That cost wasn't measured | Probe P build log; `@vercel/python` source |
| A new project's first `vercel deploy` went to production | Probe P; removed with the owner's OK |
| S0: `/` and `/api/health` 200; `/api` in `hnd1` with top-level `regions`; service-level headers applied; preset left at FastAPI | Vercel preview, 2026-11-09 |
| `hakuba_api.main:app` fails to deploy ("has entrypoint \"hakuba_api/main.py\" but that path does not exist"); `src.hakuba_api.main:app` deploys, and `from hakuba_api...` imports inside the package work | S0 deploy output |
| A new project's first deploy refused `--environment preview` (`first_deployment_production`) | Real project, 2026-11-10 |
| Real bundle 323.62 MB: "exceeds the standard size; optimizing dependencies". Packages install at cold start ("Runtime dependencies installed in 2.08s"), and the project package isn't installed | Build and runtime logs, 2026-11-10 |
| The `api` service root is `/var/task`; files the script puts under `services/api/` are there | Probe on `probe-p`, 2026-11-10 |
| Checkpoint S: every row in the results table above | Protected preview, 2026-11-10/11 |

The `web` pages are prerendered and come from the CDN cache (`x-vercel-cache: HIT`, no function
segment in `x-vercel-id`), so only the `api` service has a function region.

Not verified: the live check from a phone on mobile data with the Mac's lid closed (Success
criterion 2, the owner's step); warm latency from a phone network; `serve-public.sh` on the new
code; a real iPhone.

#### Daily production probe
Hobby keeps function logs for 1 hour, so `.github/workflows/prod-probe.yml` runs
`scripts/probe-production.sh` every day at 04:17 JST (and on `workflow_dispatch`). It sends, in order:
`/api/health` (a cold boot when the instance was idle), `/api/route` for a fixed hotel to Happo-One
drive (the first route loads Valhalla), then both again warm. It fails on any non-200 answer, a first
request over 5 s, a warm one over 1 s, or a cold start over 5 s (Assumption 2). Cold start = first
health + first route - warm health, so one round trip is counted, as in Checkpoint S. A failed
scheduled run emails the repo owner; the table is in the run's summary for 90 days.
- The production origin is the `PROD_URL` repo secret, not the workflow file.
- The warm limit is 1 s, not 500 ms: GitHub's runners are far from the `hnd1` function.
- 04:17 JST has no friends on the app, so the first request is cold almost every day, but the probe
  can't prove it: Vercel shows no instance id. A first health under 1 s means it hit a warm instance.
- Checkpoint S measured 5.19 s in 1 of 5 cold starts, so expect an occasional false alarm. The owner
  decides whether to raise the limit (Checkpoint S: leave it as it is).
- GitHub turns off scheduled workflows after 60 days without repo activity, so a quiet off-season
  can stop the probe silently: check the Actions tab after a long pause.
- Run it by hand: `PROD_URL=<origin> scripts/probe-production.sh`; `LIMIT_S=0.05` makes the first rows fail.
- First `workflow_dispatch` runs, 2026-11-23: on a warm instance, every request 0.37–0.43 s (the
  runner's round trip that run; the next run's warm requests took 0.20–0.21 s); after about 16
  minutes with no probe traffic, a real cold start: health 4.59 s, first route 0.41 s, cold start
  4.80 s, passed. That is n=1, close to Checkpoint S's preview median of 4.75 s.

#### Valhalla's share of the cold start (measured 2026-11-23)
Two protected previews of `main` at `30dd056`, deployed from branches that never merge: one as is,
one without `pyvalhalla` (so `/api/route` answers 503). Both added a temporary `x-boot-id` and
`x-import-s` header. Every 12 minutes, each got a first `/api/health`, a first `/api/route`, then both
again, from the owner's home network; all 5 rounds landed on a new instance (new `x-boot-id`). The
first request after each deploy (6.70 s with, 3.18 s without) is left out as a first-ever start.

| Part (n=5 cold starts each) | Median | Mean ± SE | Range |
|---|---|---|---|
| Cold start with Valhalla (first health + first route − warm health) | 3.31 s | 3.27 ± 0.09 s | 2.94–3.48 s |
| First health, with Valhalla | 3.11 s | 3.11 ± 0.10 s | 2.84–3.40 s |
| First health, without Valhalla | 1.78 s | 1.99 ± 0.24 s | 1.67–2.95 s |
| **Bundle penalty:** with − without, paired by round | 1.26 s | 1.12 ± 0.27 s | 0.16–1.73 s |
| **Engine load:** first route − warm route, measured in the function | 0.113 s | 0.116 ± 0.002 s | 0.112–0.122 s |
| App import (`x-import-s`), with / without | 0.60 / 0.57 s | 0.64 / 0.64 s | 0.54–0.92 s |

- **Valhalla costs 1.1 ± 0.3 s (n=5) of a 3.3 s cold start, and almost all of it is bundle size, not
  loading Valhalla.** With 5 rounds the 95% range is about 0.4 to 1.9 s (11% to 57% of the cold start).
  The bundle with `pyvalhalla` is 324.07 MB, under the 500 MB limit but over the Python builder's
  225 MB standard size: the build says it "exceeds the standard size; optimizing dependencies", and
  in that state packages install when an instance starts ("Runtime dependencies installed in 2.08s",
  Evidence above). Without it the build prints no such line (Vercel doesn't print the size then).
  Importing Valhalla, building the Actor and the first route add only 0.12 s in the function (0.093 s
  on the Mac: import 43.5 ms, Actor 3.5 ms, first route 45.6 ms, medians of 10).
- The rest, about 2 s, is the platform starting the instance, the app's own import (0.6 s, measured to
  just before the routers are added, so slightly under; on the Mac `fastapi` alone is 0.34 s of
  0.89 s) and one round trip (0.19 s warm).
- **Limits:** n=5 per arm, one evening, one network. The 20:07 round showed only 0.16 s of penalty
  because its *without* start was slow (2.95 s, import 0.92 s). Every round started "with" first and
  "without" about 8 s later, never swapped, so if the first start warmed something both share, the
  penalty is inflated (no evidence either way). Today's previews (3.3 s) started faster than Checkpoint
  S's preview (4.75 s, 2026-11-10/11, same formula) and today's production probe (4.80 s, n=1, from a
  GitHub runner); why isn't known, so 1.1 s is today's preview number.
- **Hosted routing (Stadia Maps):** dropping `pyvalhalla` would cut about 1.1 s off a cold start,
  mostly by bringing the bundle under the 225 MB standard size; the 0.12 s engine load goes too, but
  the first call to Stadia adds a network round trip, so that part nets out to an unknown amount. That
  is real room under the 5 s target, but every route would then pay a network hop and a quota.
  Getting the bundle under 225 MB another way would bring the same gain without a new dependency
  (tested 2026-11-26, below).

**Under the standard size (measured 2026-11-26).** What fills the bundle, from the lock's production
dependencies installed as Linux x86_64 wheels (`uv pip install --target --python-platform
x86_64-manylinux_2_28`, then `du`): 325 MB in all, matching the build log's 324.11 MB.

| Part | Size |
|---|---|
| `pyvalhalla.libs/` (50 bundled libraries) | 204 MB |
| `valhalla/bin/` (`valhalla_service` and tile builders; the API never runs them) | 41 MB |
| rest of `valhalla/` (`_valhalla.abi3.so` 16 MB) | 16 MB |
| everything else (`uvloop` 16 MB, `holidays` 7 MB, `fastapi[standard]` extras, …) | 64 MB |

- `pyvalhalla` alone (261 MB) is over 225 MB, so no change to the other packages could help, and
  `excludeFiles` doesn't reach installed packages (`@vercel/python` 31.0.1 applies it to project
  files only). The `_valhalla` extension needs all 50 libraries (its `NEEDED` closure).
- The libraries are 96% zeros: auditwheel's patchelf put each segment it added at a 2 MiB file
  offset (`libz` is 2.1 MB on disk, 56 KB gzipped). `pyvalhalla` 3.9.3 is the same.
- **Fix:** `scripts/deploy-vercel.sh` runs `scripts/vendor_valhalla.py` on the staged API. It downloads
  the wheel the lock names (sha256 checked), keeps `valhalla/` without `bin/` and `pyvalhalla.libs/`,
  moves each library's segments down to the first file offset the loader accepts (addresses don't
  change), writes both under `src/` (on `PYTHONPATH`), and drops `pyvalhalla` from the staged lock.
  261 MB becomes 58 MB. The repo's lock, local dev and CI's tests still use the normal package; CI's
  `deploy-script` job runs the real step and imports the result on Linux.
- **Same answers:** on `python:3.12-slim` linux/amd64, the slim and the original package return
  byte-identical JSON for a walk, drive and bus route, a matrix and an error. The slim preview's
  build log has no "exceeds the standard size" line; current `main`'s still prints 324.11 MB.

Two protected previews from branches that never merge (`probe/cold-base` = `main` at `9b5fcc1`,
`probe/cold-slim` = this change), both with the temporary `x-boot-id` header, probed every 12
minutes from the owner's home network through `vercel curl` (curl's `time_total`). The order
alternated by round. 12 of 12 first requests landed on a new instance, and every request returned 200.

| n=6 cold starts each | Slim | Current `main` | `main` − slim, paired by round |
|---|---|---|---|
| Cold start (first health + first route − warm health) | 2.42 ± 0.22 s | 3.47 ± 0.29 s | **1.05 ± 0.16 s** (0.53–1.64) |
| First health | 2.21 ± 0.20 s | 3.27 ± 0.28 s | 1.06 ± 0.17 s |
| App import (`x-import-s`) | 0.63 ± 0.06 s | 0.59 ± 0.05 s | −0.04 ± 0.02 s |

- **The slim bundle cuts about 1.05 ± 0.16 s (n=6, mean ± SE) off a cold start**: slim was faster in
  6 of 6 rounds, whichever went first. That matches the 1.1 ± 0.3 s bundle penalty above, so the
  penalty was the bundle size, and this removes it without a new dependency.
- **Limits:** one afternoon, one network, previews, not production. Both arms are near 3 s here, so
  this doesn't explain production's 7.06 s first health from a GitHub runner on 2026-11-26; the
  daily probe after the deploy shows whether production falls by the same amount.

#### Open questions
1. ~~The `*.vercel.app` name is first-come.~~ The owner linked the project on 2026-11-10. The URL
   isn't written in this public repo; friends get it from the owner.

### Phase C: deploy from CI (accepted 2026-11-23, ADR-0009)

The owner accepted [ADR-0009](../adr/0009-deploy-from-ci.md) on 2026-11-23, and the changes below
are built. The owner steps were done on 2026-11-24 and `DEPLOY_PAUSED` was deleted, so the job runs on
every push to main; set the variable to `true` to pause it.

#### Objective
Each push to main that passes CI reaches production with no one at the Mac. A build reaches users
only after the smoke suite passes against that same build.

#### Flow
The `deploy` job in `.github/workflows/ci.yml` runs these steps:

1. Run on `push` to main only, after `needs:` every other job, in environment `production`, with
   `concurrency: production`, `cancel-in-progress: false`, `permissions: contents: read`, and
   `if: vars.DEPLOY_PAUSED != 'true'`.
2. Set up Node 24 and pnpm, run `pnpm install --frozen-lockfile` in `apps/web`, install a pinned Vercel
   CLI (`npm install -g vercel@65.14.0`, the version the Mac deploys with), and run `pnpm exec playwright install --with-deps chromium`.
3. Read the hash from `infra/valhalla/hakuba-tiles.sha256` and download `valhalla_tiles.tar` from
   release `tiles-<first 12 hex>` into `infra/valhalla/custom_files/hakuba/`.
4. Run `scripts/deploy-vercel.sh --staged` with `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`
   in this step's `env:` only. It does what `--prod` does, but calls
   `vercel deploy --prod --skip-domain --json` and prints the deployment URL read from the JSON.
5. Run the smoke suite in `apps/web` with `PROD_URL` set to that URL and
   `VERCEL_AUTOMATION_BYPASS_SECRET` in this step's `env:` only.
6. Run `scripts/promote-vercel.sh <url> jp-ski-map.vercel.app`. It promotes only if `HEAD` is still
   main's tip on origin; otherwise it exits 0 with a notice, because a newer push deploys its own
   commit. This also makes a rerun of an old run safe.
7. The same script runs `vercel promote <url> --yes`, then checks that `vercel inspect --json` on
   the production domain gives the staged deployment's `id`. It retries 12 times, 5 s apart,
   because Vercel assigns domains in a background job.

A failed step stops the job, and the production domain keeps its last good build. GitHub cancels a
waiting run when a newer push replaces it, so main's newest commit is the one that deploys.

#### Changes to the repo
1. `scripts/deploy-vercel.sh` gains `--staged`, and `scripts/promote-vercel.sh` is new.
   `scripts/test-deploy-vercel.sh` checks that `--staged` passes `--prod --skip-domain --json`,
   prints the URL from the JSON, and stops on bad input, and that the promote script skips when
   main moved on, fails when the domain never serves the staged build, and fails with `vercel`.
2. `.github/workflows/ci.yml`: the `deploy` job. Every third-party action is pinned to a commit SHA.
3. `apps/web/e2e-prod/playwright.config.ts`: `trace: "off"` when `CI` is set. A trace holds the
   bypass header, and GitHub masks secrets in logs but not inside uploaded files.
4. `DATA-LICENSES.md`: the "Road network for routing" row names the `tiles-<hash>` release instead
   of "not committed".
5. Phase B rules change (done in Accepted limits and Boundaries above):
   - "deploy only through the script" becomes "deploy through the script, run by CI or by hand";
   - "commit or publish tiles" becomes "commit tiles, or publish them anywhere other than a
     `tiles-<hash>` release with the ODbL notice";
   - the rollback runbook gains a step: after `vercel rollback`, run
     `gh variable set DEPLOY_PAUSED --body true`, because the next green push would otherwise
     promote past the rollback. Unset it once the fix is on main.
6. ADR-0006's status line names ADR-0009. The `deploy` skill says a merge to main deploys
   production, so a report that announces a merge says so, and that the script is for a hotfix.

#### Owner steps (the owner does these)
- Create a Vercel token scoped to the team that owns the project. A token scoped to the project alone
  stages the build, but `vercel promote` then fails with `Error: User not found. (404)` (CI run
  45241517699, 2026-11-24).
- Create environment `production` (deployment branches: `main`) with secrets `VERCEL_TOKEN`,
  `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` and `VERCEL_AUTOMATION_BYPASS_SECRET`.
- Publish release `tiles-3ecc1a50b85c` with the current tar (`gh release create`). The release text names ODbL 1.0 and
  "© OpenStreetMap contributors". A new tiles build needs its release before the PR that commits its
  hash merges, or that merge's deploy fails at the download.
- Then run `gh variable delete DEPLOY_PAUSED`. The next push to main deploys.

#### Success criteria
1. The first run after the PR lands leaves `/api/ski-lines` answering 200 on the production domain.
2. A run whose smoke suite fails leaves the production domain on the previous deployment. Promote and
   its check run only after every earlier step passed (GitHub's default for a step with no `if:`).
3. A pull request run never reaches the `deploy` job, and a fork's run gets no secrets.
4. `scripts/test-deploy-vercel.sh` and the other CI jobs stay green.

#### Boundaries
- **Always:** stage, test, then promote. Keep the tile hash check. Pin third-party actions and the
  Vercel CLI. Give each secret to the one step that needs it.
- **Ask first:** anything that puts the token outside the `production` environment; turning on
  Vercel's Git integration.
- **Never:** deploy from a pull request run; print the token or the bypass secret in a log; upload
  `test-results/` or a Playwright trace as an artifact.

## Changes to the repo (both phases)
1. **Hakuba-only Valhalla tiles, reproducible.** `infra/valhalla/build-hakuba.sh`: download Geofabrik
   chubu → `osmium extract` to the box in `infra/valhalla/hakuba.bbox` (`--strategy smart`) → `valhalla_build_admins`
   + `valhalla_build_tiles` with `default_speeds.json` → `valhalla_tiles.tar`. Without the speeds file, drive
   times came out up to 37% too fast. The bbox covers every resort, bus stop and lodging in `data/`;
   a test checks this with a 5 km margin (the first box, 137.70,36.45,138.00,36.90, left Otari lodgings 1 km from its edge).
2. **Rate limits on the API (no new dependency).**
   - A **global** budget per upstream protects the third parties. Photon ≤ 1 req/s, Open-Meteo ≤ 1 req/s
     (with the existing 24 h / 1 h caches, real traffic stays well below), and Google short links ≤ 1 per 2 s.
     Over budget → 503 `upstream_busy`, which the UI already shows as unavailable.
   - A **per-client** budget: 120 requests/min across the API (`/api/health` exempt). Over → 429 with
     `Retry-After`. The client is the address our trusted proxy *appended* to `X-Forwarded-For`
     (`TRUSTED_PROXY_HOPS=1` behind Funnel). Earlier hops come from the client and may be forged.
     **Measured 2026-10-31:** Next's rewrite passes `X-Forwarded-For` through but never adds one, so the
     API's socket peer is always Next (127.0.0.1). So `TRUSTED_PROXY_HOPS` unset (local dev) turns
     per-client limits off, and a missing hop means "unknown": then only the upstream budgets apply,
     never one bucket shared by everyone. Whether Funnel appends the hop is checked at Checkpoint M.
3. **Identify ourselves upstream.** `USER_AGENT` includes the public URL and drops "local dev"
   (env `PUBLIC_URL`).
4. **Security headers.** Next `headers()`: `X-Content-Type-Options: nosniff`,
   `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(self)`,
   `X-Frame-Options: DENY`. A full CSP is out of scope for v1.5: MapLibre workers need careful tuning.
5. **Not in search engines.** `robots.txt` disallows all, plus a `noindex` meta tag. Friends get the link
   directly. Being indexed would spend the upstream fair-use budgets on strangers.
6. **Ports.** `infra/docker-compose.yml` binds `127.0.0.1:8002:8002`.

## Commands
```bash
infra/valhalla/build-hakuba.sh            # → infra/valhalla/custom_files/hakuba/valhalla_tiles.tar (gitignored)
scripts/serve-public.sh                   # valhalla + api (:8011) + production web (:3000), health check
scripts/serve-public.sh --funnel          # ... then publish :3000 on https://<machine>.<tailnet>.ts.net (ask first)
scripts/serve-public.sh --stop            # Funnel off first, then stop api + web (dev servers keep running)
tailscale funnel status                   # what is public right now
```

### When the public link fails (Phase A runbook)
Seen 2026-11-02: after the Mac changed networks (it had been on the phone's hotspot, which left
with the phone), phones got `ERR_SSL_PROTOCOL_ERROR`: the Funnel relay accepted the connection but
could not hand it to the Mac. `tailscale status` looked healthy; re-applying `tailscale funnel` did
not help. A full reconnect did:
```bash
tailscale down && tailscale up --hostname=hakuba-map   # rebuilds every path; the Funnel config persists
```
- Test from a device **outside** the tailnet (a phone on mobile data, or an external fetch). From the
  Mac itself the public URL takes the tailnet shortcut, and its relay test fails even when Funnel works.
- An external fetch can succeed through another region's relay while phones in Asia fail: test from
  where the users are.
- While the Mac serves the site, keep it on a network that does not move (home Wi-Fi or a cable),
  never on the phone's hotspot.

## Testing
| What | How |
|---|---|
| Hakuba tiles give the same answers | `pytest -m live`: 4 fixed origin → resort pairs, drive and walk, equal to the Chubu build. Measured 2026-10-31: identical. |
| bbox covers all data | unit test: every coordinate in `data/*.json` is inside the bbox with ≥ 5 km margin |
| Rate limits | unit tests: token bucket refill and limits; 429 per client; 503 when the global budget is spent; cache hits don't spend budget |
| Headers, robots | e2e against `next start`: headers are present, and `/robots.txt` disallows all |
| Production build | the full e2e suite runs against `next start` (not dev) before going public |
| Live check | from a phone on mobile data (Wi-Fi off): search → bus/drive/walk → Start navigation |

## Boundaries
- **Always:** only the web port is public; check `/api/health` before turning Funnel on; keep the
  credits (OSM, OpenFreeMap, Open-Meteo, Hakuba Valley, Overture) visible.
- **Ask first:** turning Funnel on (each time it goes public after a change to what it exposes);
  creating the Oracle account or VM; changing the GitHub repo's visibility; adding any hosting service not listed here;
  upgrading any account to paid or adding a card to Render/Vercel (give the cost, its source and how it stays capped).
- **Never:** open inbound ports on the home router; publicly serve the API anywhere but `/api` on the site's origin, or expose Valhalla as a network service
  (Phase A binds it to `127.0.0.1`; Phase B has no such service); serve the dev server publicly.

## Evidence (checked 2026-10-31)
| Claim | Source |
|---|---|
| Funnel: free on all plans, beta, bandwidth limits not configurable and not published, URL on `*.ts.net` | tailscale.com/kb/1223/funnel |
| Oracle A1 free = 2 OCPU / 12 GB (halved ~June 2026); idle reclamation rule; free tier never auto-upgraded | docs.oracle.com … Always_Free_Resources.htm, oracle.com/cloud/free/faq |
| GCP e2-micro pays for its IPv4 address (~$3.6/month), so it isn't free | cloud.google.com/vpc/network-pricing |
| Open-Meteo free = non-commercial, < 10k calls/day, credit required | open-meteo.com/en/terms |
| Photon public: "reasonable" use, heavy use throttled, no numbers | photon.komoot.io, github.com/komoot/photon |
| OpenFreeMap: no request limits, attribution in the style | openfreemap.org FAQ |

## Open questions
1. **GitHub repo visibility.** See [ADR-0005](../adr/0005-repo-visibility.md): friends only this
   season, and the repo stays public for now.
2. **Branch name.** Local is `master`, but `ci.yml` triggers on `main`, so CI would never run. Rename to `main` before the first push.

### Release gate (2026-12-27)

What CI's `deploy` job does around a promotion. The job is also the lock: one at a time, never cancelled.

1. **Before.** The smoke suite passes on the staged build, and `scripts/release_gate.py` finds every test designated for
   `staged` in `scripts/release_gate.json` among the passed ones. A renamed, skipped or filtered-out test closes the gate.
2. **Promote.** `scripts/promote-vercel.sh` first notes the deployment it replaces, and whether that one reports a contract
   version, so has been through Prepare.
3. **Deploy-complete** ([SPEC-api-contract](SPEC-api-contract.md)), tried for about a minute. If it never holds, the job fails
   and nothing rolls back by itself: look at what production serves.
4. **After.** `scripts/probe_map_files.py` reads the first 16,384 bytes and three tiles of each PMTiles file: 206, the
   right `Content-Range`, the committed bytes. Then `e2e-prod/after-deploy.config.ts` runs on production, on a 390×844
   phone and a laptop, in English and Japanese.
5. **A failure in step 4 rolls back first:** `scripts/rollback-vercel.sh` returns to the deployment noted in step 2, unless it
   never completed Prepare. The next green push to main deploys again, so fix main before it.
   **Not when Vercel's firewall held the check up.** The checks on production send the bypass header, which keeps the bot
   protection from challenging them, but Vercel still challenges what it takes for an attack. Such an answer carries
   `x-vercel-mitigated`. When that explains every failed test, the job fails without a rollback: look by hand.
   After a real rollback, set `DEPLOY_PAUSED=true` before anything else, then look for the cause.
6. **The record.** `release-<commit>` is an artifact kept for 90 days: commit, deployment, two health reads, the time
   it completed, the deployment before, and `released`, `rolled back` or `failed`.

**To add a check on production** (the terrain noise scenario, for example): put the test in `apps/web/e2e-prod/`, in a file that
`playwright.config.ts` ignores, and its `project › title` in the `after-deploy` list. `repeatEach` covers "cold load × 5".

A real rollback by this script has not been rehearsed yet.

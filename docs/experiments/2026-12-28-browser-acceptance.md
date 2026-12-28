# Browser acceptance: tools, grader and routing

Date: 2026-12-28. The owner's rule of that day: a claim counts only when it was seen in a browser or simulator.

**Status: done on a locally served build. Production, WebKit and a real device are UNVERIFIED.**

## Setup

- The whole stack (PRs 292 to 299) merged with main `14af920`: the production Next build, the API with live resort
  reports, and the MCP server, behind one address routed like `vercel.json`.
- Chromium 159 through Playwright. **Phone** is iPhone 14 emulation, 390x844, by tap. **Desktop** is 1440x900, by click.
- The 7 tools have no page of their own, so a small test page sent the MCP calls and showed the answers. A switch in
  front of the API made the failures. Neither is in the repo.
- Ask ran with a stand-in for the model that obeys the forced tool. It shows the path, not the quality of an answer.

## What the browser showed

Phone and desktop were run separately and showed the same values and texts.

| Claim | Seen, phone and desktop |
|---|---|
| Exactly 7 tools | `/connect` lists 7, in English and Japanese, 0 px of sideways overflow |
| API answers 503, drops the line, or sends rubbish | All 7 tools: `isError` true, `UPSTREAM_UNAVAILABLE` |
| API hangs | All 7 tools: `UPSTREAM_TIMEOUT`; `route` on its own after 40.4 s |
| API says when to come back | `retryAfterSeconds: 17`, as sent |
| Breaker | After 3 failures "Not called … 30"; 31 s later the tool answers again |
| Reasons are told apart | "zzqxv" `NOT_FOUND`; Nagano Station `OUT_OF_SCOPE`; 23:30 `SERVICE_ENDED`; 10 July 2027 `NO_DATA` |
| Reported snow | 10 of 10 resorts, `reported`, with source and time; Goryu 80 cm, 30 new. Same through the production API |
| Not reported (Cortina's report removed) | Tool: `value` null, the 133 cm estimate only in `modelEstimate`, rank null |
| The same on `/today` | "—" and "Not reported"; 「—」「発表なし」 |
| A model value ranked first by the API | The ranking is refused: "a snow rank without a report" |
| API down on `/today` | "The snow reports can't be read right now." / 「積雪情報を読み込めません。」 |
| `near`, through the production API | onsen: 栂の湯 from Tsugaike, 竜神の湯 from Goryu; ホテル from Hakuba Station: ホテル白馬 first |
| Grader, on an MLflow server | 9 of 9 rebuilt correct runs pass, 21 of 21 broken ones fail, "L2 agreement 100% (30/30)" |
| Routing on | Bus question: `search_place`, `next_buses`; API down: hands over after the first step; open question: no path |
| Routing trace | intent `next_bus`, the path, `enforced true`; no question and no hotel name |
| Search model server | `/health`: 1,015 entries, `bi-encoder`, so no reranker is served |

The official pages were read by script, not in the browser: 10 of 10 resorts, 0 differences.

## Defects this found

1. **The grader failed every run read from an MLflow server.** The server returns the list of called tools already
   parsed; the grader parsed it again, crashed, and the crash was reported as a wrong answer. The tests used only a
   local file. Fixed in PR 294: both forms are read, and a crashed scorer stops the run.
2. **`/connect` cut the first tool's description in mid-sentence.** Fixed in PR 292.

## UNVERIFIED

- Production behaviour of this work: nothing is merged. WebKit and a real device.
- Anything with a real agent or judge: pass^3, live routing, ablation runs, judge calibration.
- **No screen exists for these, so they rest on unit tests only**: the blind-set gate (B4), the leakage check (B5), the
  registry, artefact and calibration rules (B6, B7), and in B8 the scorecard, session slices and the `route` invariant.
  Refusing a candidate model was seen in a terminal, not in a browser.
- The reranker with real weights.

`passes` in `services/mcp/evals/progress/` is true only for what the first table shows.

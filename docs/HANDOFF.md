# Handoff: where each workstream stands

Written 2026-12-18 so that Codex or Antigravity can pick up jp_ski_map work from Claude Code.
Read [`AGENTS.md`](../AGENTS.md) (same file as `CLAUDE.md`) for setup and checks.

## Hard rules

1. No merge to main and no production deploy (Vercel, Workers, unsetting `DEPLOY_PAUSED`) without the owner's (Jie) explicit OK. Push to a branch, open or update a draft PR, stop.
2. Test sets are scored once. Tune on dev only (`ml/search/evals/eval_dev_v5.json`, `services/mcp/evals/trip_questions.json`). A test set already scored (`eval_test_v5.json`) is never rerun to choose a config.
3. Never print, log or commit keys or secret URLs: `GEMINI_API_KEY`, `HAKUBA_SEMANTIC_URL` (holds a key), `HAKUBA_MCP_TOKEN`, Google credentials. The repo is public.
4. Ask the owner before any paid run (Vertex AI, Gemini API, Claude API, Workers AI beyond the free tier), any install outside a project's lock file, and any new account or cloud resource.
5. Prefer open-source / industry-standard tools over hand-written code (Meilisearch, BGE-M3, MLflow, GTFS validator, Pandera, MapLibre), even where a custom version scores a little better: the owner explains this design in interviews.
6. Timetable data: store only extracted times and stops, credit Hakuba Valley Promotion Board, never republish official images or PDFs.
7. Claude skills (`.claude/skills/deploy`, `new-worktree`, `daily-retro`) are plain Markdown in `SKILL.md`; read and follow them by hand. A deploy still needs rule 1.

Checked in the repo on 2026-12-18: branches, PR numbers and states, file paths. Marked
**(unverified)** where the fact comes from the owner's notes or a job on the owner's Mac.

| Workstream | Branch / PR | State |
|---|---|---|
| Place search | PR #227, merged | test v5 scored once; cascade not deployed |
| Vertex AI Search arm | PR #227, merged | test v5 scored once: 181/200, level with the cascade (180) |
| Agent eval with MLflow scorers | PR #225 | MLflow built-in scorers grade the saved answers: dev 95/100, test 97/100; the old grader still decides the report and the CI gate |
| Shuttle timetable / GTFS | PR #228, merged 2026-12-18 | in production; two open data items |
| Frontend (MapLibre) | none yet | ideas listed, not all built |

Other open PRs: #224 (`experiment/bge-m3-place-search`, draft) and #222 (dependabot vite bump).
Leave both as they are unless the owner asks.

## 1. Place search (Meilisearch → BGE-M3 cascade)

- Report: [`docs/experiments/2026-12-18-search-preprocessing-dev-v5.md`](experiments/2026-12-18-search-preprocessing-dev-v5.md).
- Frozen config: `ml/search/experiments/2026-12-18-search/frozen-v5.json`. Scripts: `v5_dev.py`, `v5_score.py`, `meili_bge.py` in the same folder.
- Test v5 (`ml/search/evals/eval_test_v5.json`, 200 queries) was scored **once**: cascade 180/200, Meilisearch alone 165, BGE-M3 alone 157, lexical 132. Test v5 is now used; do not rerun it to choose anything.
- Production is still lexical + BGE-M3 (PR #226). The cascade is **not deployed**.

Next:
1. Wait for the owner to say whether to deploy the cascade. Do nothing on production before that.
2. If they say yes: write the change on a new branch from main, behind the same `HAKUBA_SEMANTIC_URL` switch, open a draft PR, run the API checks:
   ```sh
   cd services/api
   uvx --from 'uv==0.9.30' uv run --frozen ruff check
   uvx --from 'uv==0.9.30' uv run --frozen ruff format --check
   uvx --from 'uv==0.9.30' uv run --frozen pyright
   uvx --from 'uv==0.9.30' uv run --frozen pytest -q
   uvx --from 'uv==0.9.30' uv run --frozen python -m hakuba_api.data.validate
   ```

Done when: the owner has decided, and (if yes) a draft PR with green CI exists.

## 2. Vertex AI Search comparison arm

- Script: `ml/search/experiments/2026-12-18-search/vertex_v5.py` (`setup`, `dev OUTDIR`, `test OUTDIR RAW`). Protocol is the "Vertex AI Search as a comparison arm" section of the search report. It is a comparison arm, not ground truth: no label changes because of it.
- **(unverified)** Running on the owner's Mac as a background job (setup → dev threshold → test once), Google Cloud project `jp-ski-map`, paid from the owner's GenAI App Builder credit.
- The `test` step refuses a second run by design. Never work around that.

Next:
1. Ask the owner for the job's output folder (the OUTDIR they used). Do not start a new run without their OK: it costs money.
2. Add the dev threshold table and the single test result to the report, under the protocol section, with the paired difference vs the cascade and vs Meilisearch alone.
3. Put the pooled label-check queries in a list for the owner to review by hand.

Done when: the report has the Vertex AI Search numbers and the owner has the label-check list. Commit to `eval-expand-200`, push, do not merge.

## 3. Agent eval with MLflow GenAI scorers

- MLflow grading (PR #225; the old grader still decides the report and the CI gate): `mlflow.genai.evaluate` with MLflow built-ins only. `l2_trajectory` is a code scorer that checks the tool calls from the trace; `correctness` is `ExpectationsGuidelines` with each question's whole `check` as its guideline; `useful` is `Guidelines` (the user's language, actionable, timetable times not live positions). Code: `services/mcp/evals/mlflow_scorers.py`.
- Scores on the saved 2026-12-18 answers, judge `vertex_ai:/gemini-3.8-flash` at default thinking: **dev 95/100, test 97/100** (test scored once). The old hand-written grader gave dev 92, test 94 ([`docs/experiments/2026-12-18-agent-eval-200.md`](experiments/2026-12-18-agent-eval-200.md)).
- Limitation: no human labels, so these are automated scores, not calibrated accuracy. `correctness` passed 100/100 on dev, so it may be lenient.
- `grounded` (a Guidelines judge over the tool output) is opt-in: `--mlflow-judges grounded`. Against the old judge it agreed on 34/100 at first, 75/100 after a guideline fix (kappa 0.06). Most of its remaining fails came from context it lacked (today's date, tool output past the 4,000-character cut), and with no human labels it could not be calibrated, so it was dropped from the default.
- `--mlflow-reuse-run RUN_ID` reuses unchanged judges' verdicts from an earlier MLflow run, so a re-run pays only for the judges it needs. Gemini thinking tokens were 82% of the judge cost; `thinkingLevel: low` flipped 1 of 3 trial verdicts, so it was not used.
- Outputs and the metered run scripts live outside the repo, in `~/Desktop/projects/jp_ski_map_ml_artifacts/agent-eval-2026-12-18/` (`grader_comparison_v2_dev.md`, `grader_comparison_final_test.md`, `judge_run.sh`, `metered_run.py`).
- Branch `wip/timetable-times-grounded` holds an unfinished code scorer that checks the answer's times against the tool output. It is untested and not part of PR #225.

Next: nothing required. Any new judged run costs money: ask the owner first. The test set is used; do not rerun it to choose a grader.

## 4. Shuttle timetable and GTFS

- PR #228 merged and deployed 2026-12-18: home-stop-first ranking, GTFS export (267 of 374 trips, gtfs-validator 0 errors), Pandera checks, `stop_lines` / `line_stops` in the API and MCP tools.
- Open (from the PR #228 description):
  1. Hotel Hakuba appears as an untimed stop on F3 (to Hakuba47) and G1, but the official map shows no direct ride from there to Hakuba47. Check it against the official per-stop PDF; fix the data, not the code.
  2. F/G lines need travel times recomputed with Valhalla before their trips go into the feed. Valhalla is stopped; start it from the main checkout: `docker compose -f infra/docker-compose.yml up -d valhalla`. Tiles come from `infra/valhalla/`.

Next: one branch per item from main, run the API checks above and the GTFS validator, draft PR.

Done when: both items have a draft PR with green CI. Timetable rule: store only extracted times and stops, credit Hakuba Valley Promotion Board, never commit official images or PDFs.

## 5. Frontend (MapLibre)

- `apps/web` is Next 16 with MapLibre. Read `apps/web/AGENTS.md` and `apps/web/node_modules/next/dist/docs/` before writing Next code.
- **(unverified)** A list of MapLibre improvements was written in an earlier shuttle task; not all are built and the list is not in the repo. Ask the owner for it before starting.

Checks:
```sh
pnpm --dir apps/web exec biome ci
pnpm --dir apps/web typecheck
pnpm --dir apps/web test
```
Start the dev server with `pnpm dev` (it copies the MapLibre worker).

## Branch hygiene

- `eval-expand-200` (PR #227) holds the reports. Push to it; do not merge it.
- `eval-2026-27-timetable` is parked. Do not touch it.
- GitHub deletes merged branches: check a PR is still open before pushing to its branch.
- Commit as the repo-local noreply identity, and write PR descriptions from `.github/pull_request_template.md`.

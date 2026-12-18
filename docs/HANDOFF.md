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

Updated 2026-12-19. PR #230 addressed the dependency alerts. PR #234 covers MLflow tracing,
the report and CI gate, and the README architecture diagram. Production tracing is disabled
until a tracking server is configured. The local eval writes to SQLite by default.

## 1. Place search (Meilisearch → BGE-M3 cascade)

- Report: [`docs/experiments/2026-12-18-search-preprocessing-dev-v5.md`](experiments/2026-12-18-search-preprocessing-dev-v5.md).
- Frozen config: `ml/search/experiments/2026-12-18-search/frozen-v5.json`. Scripts: `v5_dev.py`, `v5_score.py`, `meili_bge.py` in the same folder.
- Test v5 (`ml/search/evals/eval_test_v5.json`, 200 queries) was scored **once**: cascade 180/200, Meilisearch alone 165, BGE-M3 alone 157, lexical 132. Test v5 is now used; do not rerun it to choose anything.
- PR #231 shipped the cascade after the comparison in #227. See the README for the deployed architecture.

## 2. Vertex AI Search comparison arm

- Script: `ml/search/experiments/2026-12-18-search/vertex_v5.py` (`setup`, `dev OUTDIR`, `test OUTDIR RAW`). Protocol is the "Vertex AI Search as a comparison arm" section of the search report. It is a comparison arm, not ground truth: no label changes because of it.
- PR #227 recorded the single test run in the search report. Vertex scored 181/200 against the cascade's 180/200. No shared first result disagreed with a label. The comparison is complete.

## 3. Agent eval with MLflow GenAI scorers

- MLflow grading (PR #225; MLflow decides the report and the CI gate): `mlflow.genai.evaluate` with built-in judges and a custom timetable scorer. `l2_trajectory` is a code scorer that checks the tool calls from the trace; `correctness` is `ExpectationsGuidelines` with each question's whole `check` as its guideline; `useful` is `Guidelines` (the user's language, actionable, timetable times not live positions). Code: `services/mcp/evals/mlflow_scorers.py`.
- Scores on the saved 2026-12-18 answers, judge `vertex_ai:/gemini-3.8-flash` at default thinking: **dev 95/100, test 97/100** (test scored once). The old hand-written grader gave dev 92, test 94 ([`docs/experiments/2026-12-18-agent-eval-200.md`](experiments/2026-12-18-agent-eval-200.md)).
- Limitation: no human labels, so these are automated scores, not calibrated accuracy. `correctness` passed 100/100 on dev, so it may be lenient.
- `grounded` (a Guidelines judge over the tool output) is opt-in: `--mlflow-judges grounded`. Against the old judge it agreed on 34/100 at first, 75/100 after a guideline fix (kappa 0.06). Most of its remaining fails came from context it lacked (today's date, tool output past the 4,000-character cut), and with no human labels it could not be calibrated, so it was dropped from the default.
- `--mlflow-reuse-run RUN_ID` reuses unchanged judges' verdicts from an earlier MLflow run, so a re-run pays only for the judges it needs. Gemini thinking tokens were 82% of the judge cost; `thinkingLevel: low` flipped 1 of 3 trial verdicts, so it was not used.
- Outputs and the metered run scripts live outside the repo, in `~/Desktop/projects/jp_ski_map_ml_artifacts/agent-eval-2026-12-18/` (`grader_comparison_v2_dev.md`, `grader_comparison_final_test.md`, `judge_run.sh`, `metered_run.py`).
- PR #234 adds the timetable scorer to CI. It checks times in pipe-prefixed rows against the question and successful tool responses. Historical scores above are from #225.

Next: nothing required. Any new judged run costs money: ask the owner first. The test set is used; do not rerun it to choose a grader.

## 4. Shuttle timetable and GTFS

- PR #228 merged and deployed 2026-12-18: home-stop-first ranking, GTFS export (267 of 374 trips, gtfs-validator 0 errors), Pandera checks, `stop_lines` / `line_stops` in the API and MCP tools.
- PRs #229 and #232 added F/G road-time estimates and shipped them. The feed covers 374/374 trips with 667 estimated stop times. After #233, the validator reports zero errors and a loop warning in two places.
- Open data check from #228. Verify Hotel Hakuba on F3 and G1 against the official per-stop PDF before recommending a direct ride to Hakuba47. Keep only extracted facts in the repository.

## 5. Frontend (MapLibre)

- `apps/web` is Next 16 with MapLibre. Read `apps/web/AGENTS.md` and `apps/web/node_modules/next/dist/docs/` before writing Next code.
- PR #233 added coloured bus lines and a stop card with departures, service dates and the source. The phone layout uses a bottom sheet.

Checks:
```sh
pnpm --dir apps/web exec biome ci
pnpm --dir apps/web typecheck
pnpm --dir apps/web test
```
Start the dev server with `pnpm dev` (it copies the MapLibre worker).

## Branch hygiene

- `eval-expand-200` (PR #227) has merged. Read the reports on main.
- `eval-2026-27-timetable` is parked. Do not touch it.
- GitHub deletes merged branches: check a PR is still open before pushing to its branch.
- Commit as the repo-local noreply identity, and write PR descriptions from `.github/pull_request_template.md`.

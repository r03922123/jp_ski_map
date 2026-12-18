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
| Place search | `eval-expand-200`, draft PR #227 | test v5 scored once; cascade not deployed |
| Vertex AI Search arm | `eval-expand-200`, draft PR #227 | script written, run on the Mac **(unverified)** |
| Agent eval with MLflow scorers | `eval/mlflow-scorers`, draft PR #225 | trial; old grader is still in charge |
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

- Old grader (in charge): dev 92/100, test 94/100 on the 100-question sets, US$9.87 in all ([`docs/experiments/2026-12-18-agent-eval-200.md`](experiments/2026-12-18-agent-eval-200.md)).
- Draft PR #225, branch `eval/mlflow-scorers`: `services/mcp/evals/mlflow_scorers.py` (L2 code scorer from the trace; `Correctness`; `Guidelines` named `useful`; a `grounded` Guidelines judge that reads tool output from the trace), `--mlflow-scorers`, `--mlflow-judge-model`, `--compare-out` in `run_eval.py`, and `compare_graders()` with agreement and Cohen's kappa per layer.
- **(unverified)** Old-vs-new judge comparison running on the owner's Mac through Vertex AI, project `jp-ski-map`, model `gemini-3.8-flash`, capped at about US$3. Its script and output are not in the repo.

Next:
1. Get the comparison output (`grader_comparison.md` or the `--compare-out` file) from the owner.
2. Read agreement rate and kappa per layer. For each disagreement, decide whether the old or new judge is right, and tighten the `useful` / `grounded` guideline text in `mlflow_scorers.py` where the new judge is wrong.
3. Run the unit tests (free):
   ```sh
   cd services/mcp
   uvx --from 'uv==0.9.30' uv run pytest -q tests/test_mlflow_scorers.py
   uvx --from 'uv==0.9.30' uv run ruff check && uvx --from 'uv==0.9.30' uv run pyright
   ```
4. A new judged run costs money: ask first. Then merging PR #225 waits for the owner's OK.

Done when: the PR description has the agreement numbers and the guideline fixes, CI is green, and the owner has decided on the merge.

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

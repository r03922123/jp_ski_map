# jp_ski_map · Maintenance Mode (2026-12-19)
Takeover phase: tidy (next when: catalogue price and night-skiing gaps are resolved)
## Hard rules for every coding agent (Claude Code, Codex, Antigravity; `AGENTS.md` is this file)
- No merge to main and no production deploy without the owner's (Jie) explicit OK. Test sets are scored once; tune on dev. Never print or commit keys (`GEMINI_API_KEY`, `HAKUBA_SEMANTIC_URL`, `HAKUBA_MCP_TOKEN`). Ask before paid runs, new installs or new accounts. Prefer open-source / standard tools. Full list and where each workstream stands: `docs/HANDOFF.md`; Claude skills in `.claude/skills/*/SKILL.md` are plain Markdown any agent can follow.
Layout: `apps/web` (Next 16 + MapLibre), `services/api` (FastAPI), `services/mcp` (agent tools + evals), `services/search-worker` (BGE-M3 on Workers AI), `ml/search`, `ml/timetable_vlm`, `pipeline` (data build), `infra` (Valhalla), `docs/specs`, `docs/adr`, `docs/experiments`. Python projects use `uvx --from 'uv==0.9.30' uv ...`; web uses pnpm.
- Parked branch `eval-2026-27-timetable` at `ba8ab2c` holds unfinished eval work. Leave it untouched.
- Maintenance only. Read `docs/HANDOFF.md` for acceptance and recovery, `tasks/todo.md` for deferred issues. `docs/specs/SPEC.md` is the module map; each module has its own `docs/specs/SPEC-*.md`.
- How the agent loop works: `docs/harness.md`. `python3 scripts/check_docs.py` (CI job `docs`) fails on broken links
  and on paths a SPEC names that don't exist. The source watch flags unversioned stop sheets for manual review.
- Run checks inside each project, as CI does (`.github/workflows/ci.yml`): from the repo root, pytest and pyright find
  no config. API: `uv run --directory services/api --frozen` + `ruff check`, `ruff format --check`, `pyright`,
  `pytest -q`, `python -m hakuba_api.data.validate` (services/mcp: the first four). Web: `pnpm --dir apps/web exec biome ci`
  (`pnpm lint` rewrites files), `typecheck`, `test`, and `build` in a worktree only. Deploy script:
  `scripts/test-deploy-vercel.sh` (not `sh …`: POSIX mode leaks per-test env vars); hook: `scripts/test-guard-mcp-token.sh`. One test: `uv run --directory services/api --frozen pytest tests/test_health.py -q`,
  `pnpm --dir apps/web test tests/PinCard.test.tsx`, `pnpm --dir apps/web e2e e2e/map.spec.ts`.
- e2e starts or reuses whatever answers on :8010 and :3000, so point `E2E_BASE_URL` at your own server, and add
  `E2E_PROD=1` against `next start` or a deploy.
- Start the web server with `pnpm dev`: it copies the gitignored MapLibre worker first, and without it every map test
  times out. Turbopack can serve a stale `globals.css` after a restart: grep the served CSS before trusting a
  screenshot, and `rm -rf apps/web/.next/dev` if it's old.
- apps/web is Next 16, whose APIs differ from training data: read `apps/web/node_modules/next/dist/docs/` before
  writing Next code (the same warning is in apps/web/AGENTS.md).
- To change a Python dependency, run `uvx --from 'uv==0.9.30' uv lock` in that project: this Mac's uv 0.5.9
  rewrites the whole lock.
- main is protected: changes land through a PR with CI green, committed with the repo-local noreply identity.
  GitHub deletes merged branches, so check the PR is still open before pushing to it. Write the description from
  `.github/pull_request_template.md`: a PR opened through the API or `gh pr create --body` starts without it.
- Playwright MCP (`.mcp.json`, pinned, isolated, headless, phone viewport) is for looking at your own dev server after a
  UI change; screenshots go to the gitignored `.playwright-mcp/`. Use Claude in Chrome only for other sites.
- Procedures are skills; invoke them with the Skill tool: `deploy` (Vercel preview or production, smoke test,
  `vercel` commands; once `DEPLOY_PAUSED` is unset, a merge to main is a production deploy, ADR-0009), `new-worktree` (dependencies, free ports, `API_URL`, `E2E_BASE_URL`, shared services),
  and `daily-retro` (06:00 via launchd, `scripts/daily-retro/install.sh`: MLE, AI-engineer, full-stack and UX reviewers,
  a tech writer and a PM step, on Opus, write proposals and article drafts to the gitignored `.ops/`). Production runs only on
  Vercel; `scripts/serve-public.sh --funnel` makes the Mac public, so ask the owner first.
- Public MCP for AI chats runs at `/mcp` with setup at `/connect`. Legacy private links still work (SPEC-agent-tools). The token lives
  only in Vercel's env and the owner's `~/.config/jp_ski_map/mcp-connector-url.txt`; never commit or print it (the repo
  is public). The production URL itself is public in the README (ADR-0008). `.claude/hooks/guard_mcp_token.py` denies reading that file and committing a
  token-shaped path.
- ML experiments: `ml/search` (embedding server on :8032, fine-tune, evals → local MLflow), `ml/timetable_vlm` (local VLM drafts, never served), `services/mcp` (agent tools). Each is its own uv project; use `uvx --from 'uv==0.9.30' uv sync`. Semantic search is off unless the API has `HAKUBA_SEMANTIC_URL`; production's points at `services/search-worker` (its README: deploy, refresh vectors, turn off). That URL holds a key: never print or commit it. Only one model trains at a time: two at once swap the 16 GB Mac to a halt.
- Valhalla (:8002) is shared by every checkout and is stopped: start it from the main checkout with `docker compose -f infra/docker-compose.yml up -d valhalla` when routing work or the e2e route and trip-card specs need it. In a worktree, see the `new-worktree` skill.

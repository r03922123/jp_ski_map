# Hakuba Ski Map · rules for every coding agent

Claude Code, Gemini CLI, Antigravity and Codex share this file. Edit it here; `CLAUDE.md` only imports it.

**Maintenance mode since 2026-12-19.** Takeover phase: tidy (next when: catalogue price and night-skiing gaps are
resolved). Work on defects, seasonal data and what the owner asks for. The one module still in progress is
`docs/specs/SPEC-hakuba-table.md`.

## Before you edit, read the rules of that folder

| Folder | Rules | Covers |
|---|---|---|
| `apps/web/` | `apps/web/AGENTS.md` | Next 16, MapLibre worker, dev server and e2e traps |
| `services/`, `data/`, `infra/`, `scripts/` | `services/AGENTS.md` | API contract, data checks, MCP token, search, Valhalla, deploy script |
| `ml/` | `ml/AGENTS.md` | One model at a time, eval discipline |
| `pipeline/` | `pipeline/AGENTS.md` | Allowed sources, replay |

Then read the module's spec: `docs/specs/SPEC.md` maps modules to `docs/specs/SPEC-*.md`. Decisions are in `docs/adr/`,
open limitations in `tasks/todo.md`, acceptance and recovery in `docs/HANDOFF.md`, this setup in `docs/harness.md`.

## Hard rules

- No merge to main and no production deploy without the owner's (Jie) explicit OK. A merge to main
  deploys production unless `DEPLOY_PAUSED` is set (ADR-0009).
- Never print or commit keys: `GEMINI_API_KEY`, `HAKUBA_SEMANTIC_URL`, `HAKUBA_MCP_TOKEN`. The repo is public.
- Ask before paid runs, new installs and new accounts. Prefer open-source and standard tools.
- Test sets are scored once; tune on dev.
- Production runs only on Vercel. `scripts/serve-public.sh --funnel` makes the Mac public: ask first.

## Checks and commits

- `make help` lists the checks: `make check` and `make test`, or one project (`make check-api`, `make test-web`). They
  run inside each project, as CI does; from the root, pytest and pyright find no config.
- Lock Python dependencies with `uvx --from 'uv==0.9.30' uv lock` in that project: an older uv rewrites the whole lock.
- `make docs` fails on broken links, paths that don't exist, a spec without a status, or an agent that would miss a rule.
- main takes changes only through a PR with CI green, committed with the repo-local noreply identity. Check that the
  PR is still open before pushing to it. Fill in `.github/pull_request_template.md`: `gh pr create --body` skips it.
- Skills in `.claude/skills/` (also at `.agents/skills`): `deploy` before any `vercel` command, `new-worktree` before
  running servers in a worktree, `daily-retro` for the 06:00 role review.

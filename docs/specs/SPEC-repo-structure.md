# Spec: Repo Structure (Google Open-Source Polyglot Standard) — V1

Status: implemented

> Cross-cutting initiative of [SPEC.md](SPEC.md), following the confirmed Statement of Intent for **Option A**.
> Changes no runtime behaviour, API contract, or Vercel deployment paths.

## Objective

Reorganize the repository layout, documentation hierarchy, developer tooling, and offline ML package boundaries so that:
1. **Human readers** (the owner as an ML Scientist transitioning to MLE/AI Engineer, and technical reviewers/interviewers) immediately grasp the system architecture, ML/AI rigor, and how to run/verify every component from the root.
2. **Coding agents** (Claude Code / Antigravity) navigate via a shallow, deterministic context map (`CLAUDE.md` ≤ 40 lines at root + local `AGENTS.md` / `README.md` per domain) without loading stale or bloated root clutter.
3. **Production vs. offline boundaries** match big-tech MLE standards: online serverless services (`services/api`, `services/mcp`, `apps/web`) keep isolated dependency locks, while offline ML packages (`ml/search`, `ml/timetable_vlm`) follow standard `src/` packaging and run lint/type/unit gates in Linux CI.

## Scope & Work Streams

| Stream | Responsibility | Depends on |
|---|---|---|
| `root-and-docs` | Move `SPEC*.md` → `docs/specs/`, add root `Makefile` and `CONTRIBUTING.md`, update `scripts/check_docs.py` and `scripts/daily_retro.py` path matchers | — |
| `portfolio-and-agents` | Update `README.md`, `docs/ARCHITECTURE.md`, `docs/ml-tour.md` to reflect `ml/`, `services/mcp/`, `pipeline/`, and Stage-2 reranker / 2-VLM pipeline; add domain `AGENTS.md` / `README.md` maps (`services/`, `ml/`, `pipeline/`) while keeping root `CLAUDE.md` ≤ 40 lines | `root-and-docs` |
| `ml-packaging-ci` | Convert `ml/timetable_vlm` to `ml/timetable_vlm/src/timetable_vlm/` layout (`uv_build`, macOS `mlx-vlm` as optional extra), add `ml-search` and `ml-timetable-vlm` jobs (ruff, pyright, pure-logic pytest) to `.github/workflows/ci.yml` | — |

## Commands

```bash
# Root developer & agent entrypoints (new Makefile)
make help           # list targets
make check          # run lint + typecheck across api, mcp, pipeline, ml/*, web, docs
make test           # run unit tests across api, mcp, pipeline, ml/*, web
make docs           # python3 scripts/check_docs.py

# Individual ML gates (mirrored in CI)
uv run --directory ml/search --frozen ruff check && uv run --directory ml/search --frozen ruff format --check && uv run --directory ml/search --frozen pytest -q
uv run --directory ml/timetable_vlm --frozen ruff check && uv run --directory ml/timetable_vlm --frozen ruff format --check && uv run --directory ml/timetable_vlm --frozen pyright && uv run --directory ml/timetable_vlm --frozen pytest -q
```

## Target Project Structure

```text
.
├── AGENTS.md -> CLAUDE.md       # ≤ 40 lines: top-level repo map & hard traps
├── CHANGELOG.md                 # Keep a Changelog + Google doc style
├── CLAUDE.md                    # ≤ 40 lines (enforced by check_docs.py)
├── CONTRIBUTING.md              # New: PR workflow, quality gates, worktree/branch rules
├── DATA-LICENSES.md             # Third-party data provenance & licences
├── Makefile                     # New: uniform `make check`, `make test`, `make docs`, `make dev-*`
├── README.md                    # Updated: full system layout, MLE/AI entrypoints
├── apps/
│   └── web/                     # Next.js 16 frontend (Vercel service: web)
├── data/                        # Versioned JSON datasets (no database)
├── docs/
│   ├── ARCHITECTURE.md          # Updated: current modules & data flow
│   ├── adr/                     # Architecture Decision Records (0001–0011+)
│   ├── harness.md               # Agent harness & daily-retro loop
│   ├── ml-tour.md               # Updated: MLE/AI Engineer 15-min tour (incl. Stage-2 reranker & 2-VLM)
│   ├── specs/                   # Moved from root: SPEC.md + SPEC-*.md
│   └── ux/                      # UX reviews, behaviour cards, REA scenarios
├── infra/                       # Docker Compose (Valhalla) + tile build scripts
├── ml/
│   ├── AGENTS.md                # New: shared ML conventions (16 GB Mac, one-training-at-a-time, eval rules)
│   ├── search/                  # hakuba-search (src/hakuba_search/, tests/, evals/)
│   └── timetable_vlm/           # Upgraded to src/timetable_vlm/ + optional `mlx` extra
├── pipeline/                    # Offline data rebuild DAG (hakuba-pipeline)
│   └── AGENTS.md                # New (or README.md aligned): stage DAG & lock rules
├── scripts/                     # CI, deploy, retro, and doc-check scripts
├── services/
│   ├── AGENTS.md                # New: shared backend boundary & OpenAPI contract rules
│   ├── api/                     # FastAPI backend (Vercel service: api)
│   └── mcp/                     # MCP server & /ask endpoint (Vercel service: mcp)
├── tasks/                       # plan.md, todo.md
└── vercel.json                  # Unchanged service roots & rewrites
```

## Code Style & Conventions

- **Google Documentation Style:** Concise, active voice, concrete commands, no fluff. Every top-level directory (`apps/web`, `services/*`, `ml/*`, `pipeline/`) has a `README.md` with Purpose, Layout, Commands, and Caveats.
- **Python Packaging:** Every Python project (`services/api`, `services/mcp`, `pipeline`, `ml/search`, `ml/timetable_vlm`) uses `src/<pkg_name>/` layout, `uv_build` backend, `ruff` + `pyright` + `pytest`, and its own `uv.lock` (locked via `uvx --from 'uv==0.9.30' uv lock`).
- **Context Layering:** Root `CLAUDE.md` stays ≤ 40 lines (`check_docs.py` enforced). Domain-specific rules live in `apps/web/AGENTS.md`, `services/AGENTS.md`, `ml/AGENTS.md`, `pipeline/AGENTS.md`.

## Testing Strategy

- **Docs Gate:** `python3 scripts/check_docs.py` verifies zero broken relative markdown links across all tracked `.md` files (including moved `docs/specs/SPEC*.md`), valid backticked repo paths, and `CLAUDE.md` ≤ 40 lines.
- **Existing Gates Preserved:** `api`, `mcp`, `pipeline`, `web`, `deploy-script`, `claude-hooks` CI jobs remain green.
- **New ML CI Gates:** `ml/search` and `ml/timetable_vlm` run `ruff check`, `ruff format --check`, `pyright` (where configured), and pure-logic `pytest -q` on `ubuntu-latest` without GPU/MLX/HuggingFace downloads (heavy/macOS-only deps isolated in optional extras or mocked in unit tests).
- **Wrapper Verification:** `make docs` and `make test` succeed locally; `scripts/daily_retro.py context` runs without error against the moved `docs/specs/` paths.

## Boundaries

- **Always:**
  - Keep `vercel.json` service roots (`apps/web/`, `services/api/`, `services/mcp/`) and rewrites unchanged.
  - Keep separate `uv.lock` files per Python project so ML training/VLM dependencies never enter serverless deploy bundles.
  - Update all relative links in moved `docs/specs/SPEC*.md` files (`docs/adr/...` → `../adr/...`, etc.) and verify with `python3 scripts/check_docs.py`.
  - Use `git mv` for file moves to preserve git blame/history.
- **Ask first:**
  - Any change to `vercel.json`, `scripts/deploy-vercel.sh`, or production environment variables.
  - Merging or rebasing across branches (`feat/search-reranker-and-readyz` vs `main`).
  - Adding new Python/Node runtime dependencies beyond dev/build tooling (`uv_build`, `pyright`, `ruff`, `pytest`).
- **Never:**
  - Introduce Bazel, Monorepo workspace lockfile merging, or `OWNERS` boilerplate that adds friction without value.
  - Print or commit the MCP token or `.env.local` secrets.
  - Skip or delete failing tests to get green CI.

## Success Criteria

1. Root directory contains no `SPEC*.md` files; all 21 specs live under `docs/specs/` with `git mv` history and zero broken links (`python3 scripts/check_docs.py` exits 0).
2. `Makefile` and `CONTRIBUTING.md` exist at root; `make docs` and `make test` run cleanly.
3. `README.md`, `docs/ARCHITECTURE.md`, and `docs/ml-tour.md` accurately reflect `ml/search` (including Stage-2 reranker if branched from current HEAD, or current `main` scope), `ml/timetable_vlm` (2-VLM pipeline), `services/mcp/`, and `pipeline/`.
4. `services/AGENTS.md`, `ml/AGENTS.md`, and `pipeline/AGENTS.md` exist, and `CLAUDE.md` remains ≤ 40 lines.
5. `ml/timetable_vlm` uses `src/timetable_vlm/` layout with `mlx-vlm` separated into an optional extra so `uv sync --locked` works on Linux (`ubuntu-latest`).
6. `.github/workflows/ci.yml` includes `ml-search` and `ml-timetable-vlm` jobs, and all CI checks pass.

## Out of Scope (Deferred)

- Merging the 5 Python projects into a single root `uv` workspace.
- Moving `apps/web/`, `services/api/`, or `services/mcp/` directories.
- Resolving existing `tasks/todo.md` product/UX backlog items (D1–D9, iPhone checks, etc.) unless directly broken by moved spec links.
- Running live GPU/MLX training or HuggingFace model downloads in GitHub Actions.

## Open Questions

1. **Base branch:** Current HEAD is `feat/search-reranker-and-readyz` (1 commit ahead of `main`). Should this refactoring be built on a fresh branch off `main` (recommended for a clean, isolated PR) or on top of `feat/search-reranker-and-readyz`?
2. **Spec destination for this file:** Once approved and implemented, `SPEC-repo-structure.md` itself will move to `docs/specs/SPEC-repo-structure.md` with `Status: implemented`.

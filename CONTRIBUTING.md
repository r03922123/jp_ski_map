# Contributing to Hakuba Ski Map

Thanks for contributing. This repository is a polyglot monorepo with strict separation between **deployed services** (`apps/web`, `services/api`, `services/mcp`) and **offline ML/data tooling** (`ml/*`, `pipeline/`).

## Prerequisites

- **Node.js 24+** and **pnpm** (for `apps/web`)
- **Python 3.12** and **uv** (`uv==0.9.30` via `uvx --from 'uv==0.9.30' uv ...` when updating lockfiles)
- **Docker** (optional, for local Valhalla routing on `:8002`)

## One-time setup

```bash
pnpm install --dir apps/web
uv sync --project services/api
uv sync --project services/mcp
uv sync --project pipeline
```

For offline ML packages:

```bash
uvx --from 'uv==0.9.30' uv sync --project ml/search
uvx --from 'uv==0.9.30' uv sync --project ml/timetable_vlm          # CI/CPU pure-logic
uvx --from 'uv==0.9.30' uv sync --project ml/timetable_vlm --extra mlx  # Apple Silicon VLM inference
```

## Quality gates

Run all lint, type, doc, and unit checks before opening a PR:

```bash
make check
make test
```

Individual component targets (`make check-api`, `make test-ml`, `make docs`, etc.) are listed in `make help`.

### Locking Python dependencies

Each Python project keeps its own `uv.lock` so ML training libraries never leak into Vercel serverless bundles. Whenever you edit a `pyproject.toml`, lock with the pinned `uv` version:

```bash
uvx --from 'uv==0.9.30' uv lock --project <project-dir>
```

## Pull request workflow

1. **Read the spec first:** Architecture and module specs live in [`docs/specs/SPEC.md`](docs/specs/SPEC.md) and `docs/specs/SPEC-*.md`. Decisions live in [`docs/adr/`](docs/adr/).
2. **Branch from `main`:** `main` is protected. Never push directly to `main`.
3. **Use the PR template:** Fill out [`.github/pull_request_template.md`](.github/pull_request_template.md) (Why, What, Done when, Not covered).
4. **Docs stay a true map:** Any new or moved paths referenced in specs or docs must pass `python3 scripts/check_docs.py`.

## Security & data licences

- **Never commit secrets** (including `HAKUBA_MCP_TOKEN` or `.env.local`).
- **Respect data licences:** Check [`DATA-LICENSES.md`](DATA-LICENSES.md) and [`docs/adr/0004-open-coordinate-sources.md`](docs/adr/0004-open-coordinate-sources.md) before adding coordinates or third-party datasets.
- **No live network in unit tests:** `services/api`, `services/mcp`, and `pipeline` unit tests enforce `respx` mocking.

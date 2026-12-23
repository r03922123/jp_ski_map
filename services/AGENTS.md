# services/ — Agent Guide

Online production services deployed to Vercel (`vercel.json`):
- `services/api/` (`hakuba-api`): FastAPI backend serving `/api/*` (routing, catalog, places, snow, bus, ranking).
- `services/mcp/` (`hakuba-mcp`): Read-only MCP server and `/ask` endpoint.

## Hard rules

1. **Keep dependency locks isolated:** Never add ML training/VLM packages (`torch`, `sentence-transformers`, `mlx-vlm`) to `services/api` or `services/mcp`. Vercel Python functions have tight bundle limits; `scripts/vendor_valhalla.py` slims `pyvalhalla` at deploy time.
2. **Contract boundary:** `apps/web` consumes `services/api` types via `pnpm --dir apps/web gen:api` (`apps/web/src/lib/api-types.ts`). After changing a Pydantic response model or router schema, regenerate `api-types.ts`.
3. **No live network in default tests:** `tests/conftest.py` fails any unmocked HTTP call. Use `respx` fixtures for unit/contract tests; mark real-upstream tests with `@pytest.mark.live`.
4. **Data validation:** After any edit to `data/*.json`, run `uv run --directory services/api --frozen python -m hakuba_api.data.validate`.
5. **Lockfiles:** Update dependencies only with `uvx --from 'uv==0.9.30' uv lock`.
6. **One test:** `uv run --directory services/api --frozen pytest tests/test_health.py -q`.
7. **MCP token:** the public server is at `/mcp`, with setup at `/connect`. Legacy private links `/mcp/<token>` still work (`docs/specs/SPEC-agent-tools.md`). The token lives only in Vercel's env and the owner's home folder. Never read, print or commit it; `.claude/hooks/guard_mcp_token.py` denies that in Claude Code, Gemini CLI and Antigravity. After changing the hook run `scripts/test-guard-mcp-token.sh`. The production URL itself is public (ADR-0008).
8. **Semantic search** is off unless the API has `HAKUBA_SEMANTIC_URL`, which holds a key. Production's points at `services/search-worker` (its README: deploy, refresh vectors, turn off).
9. **Valhalla** (:8002) is shared by every checkout and is usually stopped. Start it from the main checkout with `docker compose -f infra/docker-compose.yml up -d valhalla` for routing work.
10. **Shuttle data:** no job watches the operator's page; compare it by hand before each season (`docs/HANDOFF.md`, Source monitoring). Follow the order in `docs/specs/SPEC-bus-schedules.md` after a timetable change.
11. **Deploy script:** after changing `scripts/deploy-vercel.sh` run `scripts/test-deploy-vercel.sh` (not `sh …`: POSIX mode leaks per-test env vars).

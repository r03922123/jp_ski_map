# services/ — Agent Guide

Online production services deployed to Vercel (`vercel.json`):
- `services/api/` (`hakuba-api`): FastAPI backend serving `/api/*` (routing, catalog, places, snow, bus, ranking).
- `services/mcp/` (`hakuba-mcp`): Read-only MCP server (`/mcp/<HAKUBA_MCP_TOKEN>`) and `/ask` endpoint.

## Hard rules

1. **Keep dependency locks isolated:** Never add ML training/VLM packages (`torch`, `sentence-transformers`, `mlx-vlm`) to `services/api` or `services/mcp`. Vercel Python functions have tight bundle limits; `scripts/vendor_valhalla.py` slims `pyvalhalla` at deploy time.
2. **Contract boundary:** `apps/web` consumes `services/api` types via `pnpm --dir apps/web gen:api` (`apps/web/src/lib/api-types.ts`). After changing a Pydantic response model or router schema, regenerate `api-types.ts`.
3. **No live network in default tests:** `tests/conftest.py` fails any unmocked HTTP call. Use `respx` fixtures for unit/contract tests; mark real-upstream tests with `@pytest.mark.live`.
4. **Data validation:** After any edit to `data/*.json`, run `uv run --directory services/api --frozen python -m hakuba_api.data.validate`.
5. **Lockfiles:** Update dependencies only with `uvx --from 'uv==0.9.30' uv lock`.

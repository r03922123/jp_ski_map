<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# apps/web rules

- Start the server with `pnpm dev`: it copies the gitignored MapLibre worker first, and without it every map test times
  out. Turbopack can serve a stale `globals.css` after a restart: grep the served CSS before trusting a screenshot, and
  remove `apps/web/.next/dev` if it's old.
- Lint check: `pnpm --dir apps/web exec biome ci`. `pnpm lint` rewrites files.
- One unit test: `pnpm --dir apps/web test tests/PinCard.test.tsx`. One e2e: `pnpm --dir apps/web e2e e2e/map.spec.ts`.
- e2e starts or reuses whatever answers on :8010 and :3000, so point `E2E_BASE_URL` at your own server, and add
  `E2E_PROD=1` against `next start` or a deploy. The route and trip-card specs also need Valhalla
  (`services/AGENTS.md`).
- CI runs the e2e suite with no snow or place sources (`docs/specs/SPEC-e2e-ci.md`). A new spec joins by itself; one that
  needs snow uses `fixDay`.
- Run `build` only in a worktree.
- `src/lib/api-types.ts` is generated from the API (`pnpm --dir apps/web gen:api`): don't edit it by hand.
- After a UI change, look at your own dev server on a phone-sized viewport. The Playwright MCP in `.mcp.json` (Claude
  Code) does that; its screenshots go to the gitignored `.playwright-mcp/`. Use Claude in Chrome only
  for other sites.

# Tidy · Behavior-preserving refactor

All six passes approved on 2026-12-16. Follow the [spec](../docs/specs/SPEC-refactoring.md)
and update [progress](todo.md) after each pass. Keep each commit near 300 changed
lines or fewer. Use the existing checkout on `refactor/behavior-parity` from
`origin/main` at `81edccb`. Preserve the parked branch and unrelated untracked files.

## Baseline and order

The full web suite on that base reported 699 passed and 3 failed on December 16 in
Hakuba. All failures are in BusPanel. The season start assertion expects December 12
even though the range now starts today. Two jumps target December 13 in the past.
Start with pass 0. For later passes, capture current behavior first, demonstrate
the checks detect a regression, then rerun them after the edit. Stop on unexplained
differences. The approved removals are the duplicate distance function and the
unused web wrapper. Keep existing tests and public endpoints.

0. Pin time locally in the affected tests. Exercise an in-season clamp and the
   last evening when tomorrow is out of range. Run
   `pnpm --dir apps/web test tests/BusPanel.test.tsx tests/depart-at.test.ts`
   and the full web suite. Require zero failures.
1. Compare same-point and distinct-point distances and equal-score rankings before
   replacing the private helper in places/index.py with common.geo.km. Run
   `uv run --directory services/api --frozen pytest tests/places -q`. Resolve D9.
2. Recheck `git grep -w fetchPlaces -- apps/web` for callers. Remove only the
   orphan declaration from api.ts. Run `pnpm --dir apps/web typecheck`,
   `pnpm --dir apps/web test tests/SearchBox.test.tsx` and
   `pnpm --dir apps/web e2e e2e/search.spec.ts`. Verify the API schema is unchanged.
3. Extend api.test.ts with mocked success, error, malformed body and request cases.
   Share a private response decoder in api.ts, preserving avatar handling.
   Run `pnpm --dir apps/web test tests/api.test.ts` and the first checkpoint.
4. Capture mobile bus states. Move sorting out of BusPanel, preserving its exports.
   Separately extract the repeated tomorrow action while keeping each message local.
   Run `pnpm --dir apps/web test tests/BusPanel.test.tsx tests/bus-journey.test.tsx tests/bus-place.test.ts`
   and `pnpm --dir apps/web e2e e2e/bus.spec.ts`. Compare the same mobile states.
5. Cover close and cancel separately in MapShell tests before sharing reset and
   focus logic. Preserve event ordering and the fallback focus target. Run
   `pnpm --dir apps/web test tests/MapShell.test.tsx tests/trip.test.tsx`
   and `pnpm --dir apps/web e2e e2e/route.spec.ts`. Compare mobile states and
   keyboard focus, then run the final checkpoint.

## Checkpoints after passes 3 and 5

Run the API and web checks from [project instructions](../AGENTS.md), respecting
the build restriction. Run `python3 scripts/check_docs.py` and `git diff --check`.
Use a dedicated E2E_BASE_URL and the shared Valhalla for routing. Record commands,
output, blocked checks and screenshot locations. Update the learning log before
merge. Obtain an independent fresh-context review. Push and merge require separate
owner approval.

## 2026-12-16 · Tidy checkpoint results

All six passes complete locally. The fresh reviewer found no production regression.
The review prompted one stronger check. Back retains the stop, while Close directions
clears it and keeps the start. Both focused tests passed again after that addition.

- API commands below use `uv run --directory services/api --frozen`. Both checkpoints
  returned `646 passed, 19 deselected` for `pytest -q`, `data OK` for
  `python -m hakuba_api.data.validate`, zero Pyright errors and clean Ruff checks.
  The places suite reported 210 passed and 3 deselected. Comparing the IDs, scores,
  spans and distances of 24 ranked hits from two origins with `cmp` found no change.
  The OpenAPI response hash was unchanged across a server restart.
- `pnpm --dir apps/web test` went from 699 passed and 3 failed to 711 passed.
  `pnpm --dir apps/web typecheck` passed. `pnpm --dir apps/web exec biome ci`
  exited 0 with 11 warnings in untouched files. No local build under the single
  checkout rule. CI build and merge approval remain pending.
- `E2E_BASE_URL=http://127.0.0.1:3045 pnpm --dir apps/web e2e e2e/route.spec.ts e2e/back-button.spec.ts e2e/search.spec.ts e2e/bus.spec.ts --workers=2`
  returned 17 passed. The off-season browser check also needed a fixed test clock.
  At 390 × 844 the bus list, empty list, setup and cancel screenshots were byte-identical
  with variable map tiles and markers hidden. Local captures are under
  `.playwright-mcp/parity-{before,after}-{bus,empty,setup,cancel}.png`.
- `python3 scripts/check_docs.py` returned zero problems. `git diff --check 81edccb`
  returned no output. Leave the parked branch and unrelated untracked files intact.

# Implementation Plan: Hero Avatar Scan (`SPEC-hero-avatar` V1)

Source spec: [docs/specs/SPEC-hero-avatar.md](../docs/specs/SPEC-hero-avatar.md)

> Note: Created as `tasks/plan-hero-avatar.md` rather than overwriting `tasks/plan.md` / `tasks/todo.md`, which track the main `jp_ski_map` backlog.

## Overview
Add a "Scan avatar" flow so a rider can take or pick a selfie, send it to a new `POST /api/avatar` endpoint (backed by the Gemini Image API / Nano Banana), and replace the default `HERO` pixel sprite on the map with a circular pixel-art snowboarder badge stored locally in `hakuba:rider`.

## Architecture Decisions
- **Body size handling:** `services/api/src/hakuba_api/main.py` enforces `MAX_BODY_BYTES = 64 * 1024` globally via `BodyLimit`. The web client will resize/compress the selfie on a `<canvas>` (max 512×512 JPEG, typically 30–80 KB) before upload, and `BodyLimit` will allow up to 1 MB specifically on `POST /api/avatar` so unoptimized mobile uploads don't fail unexpectedly.
- **Zero-friction quota protection:** Use the existing `hakuba_api.common.ratelimit` module for per-IP limits (3 scans/hour), plus an optional `AVATAR_ACCESS_CODE` env var (disabled unless set).
- **Non-destructive local storage:** Bump `RIDER_VERSION` from `1` to `2` in `apps/web/src/lib/game/rider.ts` with `MIGRATIONS[1]` so existing `stamps`, `quests`, and `stats` are preserved.
- **Circular badge framing:** Render the generated 256×256 WebP avatar inside a white-bordered circle with drop shadow in `HeroMarker.tsx`, mirroring horizontally with `facesLeft()` and falling back to the default `HERO` `PixelSprite` when unset or on image error.

## Task List

### Phase 1: Backend & Local State Foundation

- [ ] **Task 1: Add `POST /api/avatar` endpoint (`services/api`)**
  - **Description:** Add `google-genai` and `pillow` to `services/api/pyproject.toml` (locked with `uvx --from 'uv==0.9.30' uv lock`). Implement `POST /api/avatar` accepting multipart image upload (`jpeg`/`png`/`webp`, ≤ 1 MB), enforcing per-IP rate limit (3/hr) and optional `AVATAR_ACCESS_CODE`, calling Gemini Image API (`gemini-2.5-flash-image`, configurable via `HAKUBA_AVATAR_MODEL`) with a pixel-art snowboarder prompt, cropping/resizing to 256×256 WebP (≤ 150 KB), and returning `{ avatarDataUrl }`. Never persist the source photo.
  - **Acceptance:**
    - Valid image upload returns `200` with a 256×256 `data:image/webp;base64,...` payload ≤ 150 KB.
    - Invalid MIME type returns `400`; body > 1 MB returns `413`; missing `GEMINI_API_KEY` returns `503`; rate limit exceeded returns `429`.
  - **Verify:** `uv run --directory services/api --frozen ruff check && uv run --directory services/api --frozen pyright && uv run --directory services/api --frozen pytest tests/test_avatar.py -q`
  - **Files:** `services/api/pyproject.toml`, `services/api/uv.lock`, `services/api/src/hakuba_api/main.py`, `services/api/src/hakuba_api/avatar/router.py`, `services/api/tests/test_avatar.py`
  - **Scope:** Medium (4–5 files)

- [ ] **Task 2: `RiderState` v1 → v2 migration & avatar helpers (`apps/web`)**
  - **Description:** Bump `RIDER_VERSION` to `2` in `apps/web/src/lib/game/rider.ts`, add optional `avatarDataUrl?: string`, add `MIGRATIONS[1]`, validate `avatarDataUrl` (must be `data:image/(webp|png|jpeg);base64,...` and ≤ 250 KB), and export `setRiderAvatar(dataUrl?: string)`.
  - **Acceptance:**
    - Existing v1 saves migrate to v2 with all `stamps`, `quests`, and `stats` intact.
    - Oversized or non-image `avatarDataUrl` values are rejected without corrupting the rest of `RiderState`.
  - **Verify:** `pnpm --dir apps/web test tests/rider.test.ts` (or matching rider test file)
  - **Files:** `apps/web/src/lib/game/rider.ts`, `apps/web/tests/rider.test.ts`
  - **Scope:** Small (2 files)

### Phase 2: Map Marker & Scan UI

- [ ] **Task 3: Render custom avatar in `HeroMarker.tsx` (`apps/web`)**
  - **Description:** Update `Hero` in `apps/web/src/components/HeroMarker.tsx` (and its call site in `apps/web/src/components/MapView.tsx`) to accept/read `avatarDataUrl`. Render a circular white-bordered `<img>` badge when set, flipped horizontally when `left={true}`, falling back to `PixelSprite` `HERO` when unset or if the image fails to load.
  - **Acceptance:**
    - Custom avatar renders when `avatarDataUrl` is present and flips with `left={true}`.
    - Default `HERO` `PixelSprite` renders when `avatarDataUrl` is absent.
  - **Verify:** `pnpm --dir apps/web typecheck && pnpm --dir apps/web test tests/HeroMarker.test.tsx`
  - **Files:** `apps/web/src/components/HeroMarker.tsx`, `apps/web/src/components/MapView.tsx`, `apps/web/tests/HeroMarker.test.tsx`
  - **Scope:** Small (3 files)

### Checkpoint: Core Backend + Marker
- [ ] All API checks (`ruff`, `pyright`, `pytest`) and Web checks (`biome ci`, `typecheck`, `test`) pass.

- [ ] **Task 4: Scan & Reset Avatar UI (`apps/web`)**
  - **Description:** Add a compact "Scan avatar" / "Reset avatar" control in the web UI with a clear privacy note (*"Your photo is sent to Gemini to generate your avatar and is not stored."*), `<input type="file" accept="image/*" capture="user">`, client-side canvas resize to ≤ 512×512 JPEG, `POST /api/avatar` call, loading/error handling (`429`, `503`), and 1-tap reset back to default `HERO`.
  - **Acceptance:**
    - Selecting a photo resizes it, calls `/api/avatar`, saves `avatarDataUrl` to `hakuba:rider`, and updates the map marker.
    - Clicking "Reset avatar" clears `avatarDataUrl` and restores the default `HERO` sprite.
  - **Verify:** `pnpm --dir apps/web exec biome ci && pnpm --dir apps/web typecheck && pnpm --dir apps/web test`
  - **Files:** `apps/web/src/components/AvatarScanButton.tsx` (or similar), `apps/web/src/lib/api.ts`, `apps/web/src/components/MapShell.tsx`, `apps/web/tests/AvatarScan.test.tsx`
  - **Scope:** Medium (4 files)

### Checkpoint: Complete
- [ ] All API and Web quality gates pass (`ruff`, `pyright`, `pytest`, `biome ci`, `typecheck`, `test`)
- [ ] `python3 scripts/check_docs.py` passes
- [ ] Manual check on mobile viewport (`dev:https` with `GEMINI_API_KEY` set) confirms selfie → pixel-art `Hero` on map

## Risks and Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| Gemini Image API returns non-square or large PNG | Med | Crop to square and encode as 256×256 WebP via Pillow on the server |
| `BodyLimit` 64 KB blocks mobile photo upload | High | Resize client-side to ≤ 512×512 JPEG and allow 1 MB on `/api/avatar` |
| Public Vercel deploy quota abuse | Med | Per-IP rate limit (3/hr) + optional `AVATAR_ACCESS_CODE` env var |

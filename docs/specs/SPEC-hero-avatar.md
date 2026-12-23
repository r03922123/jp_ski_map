# Static rider avatar · v2

Use one bundled Monta Bear illustration for the map badge and rider markers.
There is no upload, avatar editor, generation endpoint or Gemini client.
Ignore previously stored custom portraits while keeping stamps, stats and quests.
Check for a local image, no creation control, an absent API schema path and
a rejected legacy POST. The original design below is historical.

## Historical hero-avatar V1

> Module of [SPEC.md](SPEC.md). Depends on: `game-theme`, `progression`. Consumed by: `web-app`.
> Status: **implemented** (V1).

## Objective

Allow a user to scan a selfie (via phone camera or photo upload, plus an optional style note) and generate a full-body pixel-art character using **Vertex AI / Gemini Image API**, replacing the default static 8-bit bear avatar (`apps/web/public/default-avatar.webp`) on the map while keeping the static 8-bit bear as a free fallback.

- **Who it's for:** `jp_ski_map` riders who want a personalized character on the map instead of the generic snowboarder sprite.
- **What success looks like:** A user taps the avatar button above the map compass, takes or picks a photo (optionally adding a style note), receives a transparent 256×256 full-body pixel-art character in a few seconds, and sees it stand directly on the map—persisting across reloads in `localStorage` and resetting cleanly back to the default `HERO` sprite on demand.

## Tech Stack

- **Frontend (`apps/web`):** Next.js 16 + TypeScript (strict), React, `<input type="file" accept="image/*" capture="user">` (works on iOS/Android Safari/Chrome without persistent camera permissions), client-side image resize/compression (≤ 512×512 JPEG) before upload.
- **Backend (`services/api`):** Python 3.12+, FastAPI, Pydantic v2, `google-genai` SDK calling `gemini-2.5-flash-image` (configurable via `HAKUBA_AVATAR_MODEL`). Supports **Vertex AI** (`GOOGLE_CLOUD_PROJECT` + `GOOGLE_CLOUD_LOCATION`, using ADC locally or Vercel OIDC + Google Cloud Workload Identity Federation in production—no static API keys or SA JSONs required) with `GEMINI_API_KEY` as a fallback.
- **Storage (V1):** Browser `localStorage` under `hakuba:rider` (`RIDER_VERSION` bumped from `1` to `2` with a pure migration in `apps/web/src/lib/game/rider.ts`). **No server database, no raw photo retention.**

## Commands

```bash
# API checks
uv run --directory services/api --frozen ruff check
uv run --directory services/api --frozen ruff format --check
uv run --directory services/api --frozen pyright
uv run --directory services/api --frozen pytest -q

# Web checks
pnpm --dir apps/web exec biome ci
pnpm --dir apps/web typecheck
pnpm --dir apps/web test

# Docs check
python3 scripts/check_docs.py
```

## Project Structure

- `services/api/` — New avatar generation router/service (validates uploaded image size/MIME type, calls Gemini Image API, resizes/crops to a 256×256 WebP/PNG icon, returns base64 data URL or image bytes; never writes raw selfies to disk).
- `apps/web/src/lib/game/rider.ts` — Bumps `RIDER_VERSION` to `2`, adds optional `avatarDataUrl?: string` to `RiderState`, and adds `MIGRATIONS[1]` so existing `hakuba:rider` saves migrate cleanly.
- `apps/web/public/default-avatar.webp` — Static 256×256 transparent 8-bit ski bear used as the default rider avatar.
- `apps/web/src/components/HeroMarker.tsx` — Renders `avatarDataUrl` (with `facesLeft()` horizontal flip and drop-shadow) when present, falling back to `/default-avatar.webp` when absent or on load error.
- `apps/web/src/` — Compact "Scan avatar" / "Reset avatar" UI trigger accessible from the map/app shell without cluttering the Maps-style layout.

## Code Style

Follow existing repo conventions (`ruff` + `pyright` strict on Python; `biome` + TypeScript strict on web). Example migration pattern in `apps/web/src/lib/game/rider.ts`:

```ts
// Pure, versioned migration in rider.ts — never drop existing stamps/stats
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  1: (raw) => ({ ...raw, version: 2 }),
};
```

## Testing Strategy

- **API (`pytest`):** Mock the `google-genai` client; test valid image upload → 200 with square image payload, oversized/non-image upload → 400/413, missing `GEMINI_API_KEY` → 503, and rate-limit enforcement. No live Gemini calls in CI.
- **Web (`vitest`):**
  - `rider.ts` migration test: v1 `hakuba:rider` JSON (stamps, quests, stats) migrates to v2 intact; corrupt or oversized `avatarDataUrl` is rejected safely.
  - `HeroMarker.tsx` test: renders custom `<img>` when `avatarDataUrl` is provided, mirrors with `facesLeft()`, and falls back to `HERO` `PixelSprite` when unset.
- **Manual / E2E:** Verify camera/file picker flow on mobile viewport (`dev:https` for real camera) and confirm `Hero` renders on MapLibre after reload.
- **Phone layout:** Keep 8 px below the search panel and 8 px between the avatar and the strip of map buttons. Below 760 px of height the avatar is left out, and below 640 px the strip lies as a row (SPEC-web-app v1.38). Check the empty search box, a selected place with Directions, and the two-box directions panel in Chromium and WebKit.

## Boundaries

- **Always:**
  - Keep `GEMINI_API_KEY` strictly on the server (`services/api`); never expose it to the browser.
  - Discard the user's original selfie immediately in memory after generating the avatar.
  - Keep the default `HERO` pixel sprite working with zero API calls for users who don't scan.
  - Validate uploaded file type (`image/jpeg`, `image/png`, `image/webp`) and max payload size (e.g., ≤ 4 MB raw, resized client-side before upload).
- **Ask first:**
  - Adding `google-genai` (and `pillow` if not present) to `services/api/pyproject.toml`.
  - Sending user selfies to Google's Gemini API (explicit consent notice in UI before upload).
  - Adding rate-limiting or a shared access gate on `POST /api/avatar` for public Vercel deployments.
- **Never:**
  - Store raw user selfies on disk, in logs, or in `localStorage`.
  - Break or reset existing `hakuba:rider` stamps/stats during the `RIDER_VERSION` bump.
  - Commit `GEMINI_API_KEY` or sample user photos to git.

## Success Criteria

- [ ] `POST /api/avatar` accepts an image upload, calls the Gemini Image API, and returns a square stylized snowboarder avatar (≤ 150 KB) without persisting the source photo.
- [ ] Rejects invalid MIME types, empty/oversized uploads, and enforces per-IP/session rate limits (returns structured 4xx/503 errors).
- [ ] `RiderState` v1 → v2 migration preserves all existing `stamps`, `quests`, and `stats` in `localStorage`.
- [ ] `Hero` on the map displays the custom avatar when `avatarDataUrl` is set, flips left/right based on travel heading, and reverts to the default `HERO` sprite when reset.
- [ ] UI shows a brief privacy note before scanning (*"Your photo is sent to Gemini to generate your avatar and is not stored."*).
- [ ] All API, Web unit tests, typechecks, linters, and `python3 scripts/check_docs.py` pass.

## Out of Scope (Deferred to V2)

- **Multi-user world / drop-in pins & speech bubbles:** Showing other riders' avatars on the map via GPS/drop-in, Ephemeral Geo/Presence backend (Supabase/Redis), and Cloudflare R2 avatar hosting.
- **Multi-pose sprite sheets:** Generating separate `idle`, `walk`, `ride`, and `bus` animation frames via AI (V1 uses one stylized avatar with CSS motion/flip).
- **Location-based outfit swaps:** Automatically changing avatar gear per resort W1–W10.

## Decisions (resolved)

1. **Avatar visual style:** **Full-body 2.5-head-tall chibi isometric pixel-art character** (matching the retro `HERO` vibe in `game-theme`), with an optional `note` field (≤ 120 chars) for custom outfit/detail.
2. **Quota protection:** **Per-IP rate limit** (3 scans/hour) by default for zero-friction onboarding, plus an optional `AVATAR_ACCESS_CODE` env var (disabled unless set) if you ever want to gate a public Vercel deploy.
3. **Background & framing:** **Transparent WebP cutout** (`#00FF00` background stripped via 4-corner flood-fill in Pillow, 256×256 RGBA WebP ≤ 150 KB) so the character stands directly on the map without a circular badge or heavy ML background-removal dependencies.
4. **Authentication (org-policy compliant):** Use **Vertex AI** (`GOOGLE_CLOUD_PROJECT` + `GOOGLE_CLOUD_LOCATION`) with ADC locally and **Vercel OIDC + Google Cloud WIF** on Vercel (since org policy disables API keys and SA key creation); keep `GEMINI_API_KEY` as a fallback.
   The Google Cloud provider accepts the default Vercel team audience and restricts the token subject to this project's production environment. `GOOGLE_CLOUD_WIF_AUDIENCE` identifies the Google Cloud provider for the exchange. After an identity change, use a synthetic image to verify a successful scan and reload the page to check that the browser reuses the result.

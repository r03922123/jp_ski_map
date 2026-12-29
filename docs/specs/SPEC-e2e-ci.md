# Spec: the e2e suite in CI

> Status: current (2026-12-26, the owner's ask after the fix round: #259 and #260 had e2e tests that CI never ran).

## Objective

A pull request that breaks a flow a person uses turns red before it is merged.

## How it runs

- The `e2e` job in `.github/workflows/ci.yml` runs `apps/web/playwright.ci.config.ts`: every spec but the
  ones below. The flows run in eight parts beside each other, the 3D table's specs on a ninth machine. `deploy` waits for it.
- One test at a time on each machine. Without a GPU the browser draws the 3D table on the CPU and can go 30 s without a new
  frame, and what waits for a frame waits too: a camera move, a panel sliding in, a tap (`e2e/frame-gaps.ts` measures it).
- What a failed or retried test had on its page is kept for 7 days, as the run's `e2e-*` artifacts.
- The API has the published route tiles (Valhalla runs inside it) and **no way out**. Snow, weather and Photon answer
  as if they were down, so no pull request reads the resorts' pages, and none turns red because one of them is.
  A test that needs snow brings its own (`fixDay` in `apps/web/e2e/fixed-day.ts`).
- The browser does fetch the base map from OpenFreeMap, as every visitor does.
- A failed test gets one more try. If that passes, the run lists it as flaky.
- A new spec runs here by itself. Leaving one out takes a line with a reason in the config.

## What stays out

| Out | Why | Where it runs |
|---|---|---|
| `table.spec.ts` | Times the camera and the frames. Without a GPU 5 of its 16 tests miss their limits | The Mac |
| `map-look`, `table-look`, `visual` | Compare with pictures taken on macOS | The Mac |
| `table-first`, `table-now`, `table-light`, one test in `full-bleed` | Skip themselves without the Mac's graphics | The Mac |
| `touch-targets` in WebKit | The same file runs in Chromium here | The Mac |
| `share-card` | Holds each picture against the live snow report | By hand, against the live API; one card in `apps/web/e2e-prod` |
| `today` | Holds the morning brief against the live reports. Its server reads them, so a test can't bring its own | By hand, against the live API |
| `demo-video` | Makes a film, tests nothing | By hand |
| Live answers from the snow sources and Photon | See above | `apps/web/e2e-prod`, against each staged build |

## Done when

- [x] The tap tests of #259 (`table-lines.spec.ts`) and the retry of #260 (`table-slow.spec.ts`: flat at 23 hours, the
  table again at 25) run on every pull request.
- [x] The deploy job needs them.

## The iPhone check

The owner, 2026-12-26: a green check must say which width it covers. `e2e/iphone.spec.ts` runs as **e2e (iPhone 390x844
Chromium)**, apart from the others: Playwright's iPhone 14 profile (Safari's name, touch, three device pixels to one) at
390 × 844. It covers the layers sheet (open, drag, close), the language button, a tap on a lift and on a run, a search that
fails and its Back button, a saved star's timing on a load and a reload, and the search box's text.
`e2e/share-phone.spec.ts` runs with it: the Share buttons, their sheet and the picture's proportions, with a blank picture.
So do `e2e/table-phone.spec.ts`, the 3D table after its graphics were lost and its labels,
`e2e/live-cams-phone.spec.ts`: a camera that streams, one that has ended and one that never answers, with a stand-in
for YouTube's player, and `e2e/parchment-phone.spec.ts`: `/parchment` from the whole valley to one resort and back, by tap
and by two fingers.
`e2e/four-maps-phone.spec.ts` (390 × 675) is there for its 120 s a test: it draws the 3D table, and ran out of the 60 s that the
`flows` jobs give.

The engine is Chromium's. An iPhone runs WebKit, which this check does not cover.

# Spec: share-cards

> Module of [SPEC.md](SPEC.md). Depends on: hakuba-table, snow-conditions, web-app. Status: in progress (2026-12-26).

One picture of the table that leaves the app: a resort's snow, or the valley's, as its owner reported it.

## What a card says

- **Reported values only.** New snow, depth and lifts, each with who reported it and when, in the picture. What nobody
  reported is "—" with "Not reported". The app may show a model's estimate marked "est."; a card never does, because it
  travels without the app round it. `apps/web/src/lib/share/facts.ts` decides this, by the source's name.
- The time is under the word "Updated", not "Reported": resorts revise their numbers during the day.
- The day is always written with the time: a card is read on other days than its own.
- The valley's card has the most new snow and the deepest snow with the resort's name, and the lifts summed, with how
  many resorts they come from. When several resorts are meant, the time runs from the oldest report to the newest.
- English only for now: the picture carries its own font, and one with Japanese is 5 MB.

## How it is drawn

- `/card/<resort id | valley | today>?format=feed|story|og` answers with a PNG, 1080 × 1350, 1080 × 1920 or 1200 × 630
  (`apps/web/src/lib/share/layout.tsx`, drawn by `next/og`). A story keeps its words clear of the first 250 px and the last 340, where
  Instagram puts its buttons.
- **The terrain is the table itself**, photographed ahead of time by `apps/web/scripts/build-card-terrain.mjs` into
  `apps/web/src/assets/card/`. The snow and weather answers are held back while it does, so nothing in the picture is a
  report of some other day. Run the script again after a change to the table's look, the terrain or `data/ski_lines.json`.
- **The colours are the table's**: dark plate, cyan edge, amber for the picked resort's name.
- **Its words are in the file too**, in an iTXt chunk read off the finished drawing
  (`apps/web/src/lib/share/png-text.ts`), so a test can check what a picture says.
- The numbers are never taken from the link: the server reads the API itself, or anyone could make a card of ours that
  says what they like.
- A CDN keeps a card until the API's half-hour slot ends. The page asks for a fresh report when Share is pressed and
  puts that report's time in the link, so the card and the page behind it agree.
- The credits OpenStreetMap and Copernicus ask for are on every card.

## Where it is

- On a resort's card, under ✕, and beside "Search · Today" on the bare table.
- The dialog shows the picture, 4:5 or 9:16, then the phone's own share sheet where it takes files, and "Save image".

## Links

- A link to a resort's view (`/?area=happo-one`) unfurls to that resort's card at 1200 × 630, `format=og`; any other link to
  the app unfurls to the valley's (`apps/web/src/lib/share/link-preview.ts`). LINE, Instagram, Threads and X read the same tags.
- The picture's address has the API's half-hour slot in it, so an app that reads the page again gets a new picture when
  the report may be new. An app that keeps its first copy for days shows an old report, which says its own day and time.
- The numbers are only in the picture: the title and the description would go stale without saying so.
- `robots.txt` lets in the programs that fetch previews, by name; search engines stay out.
- The page is still prerendered: only the tags wait for the request, and a browser doesn't wait for them.

## The morning brief

- `/today` lists all ten resorts by the new snow they reported today, with depth and lifts, each under its source and time.
  On top is the **Powder Pick**: the most reported new snow, and between equals the one with more lifts open.
- `GET /api/brief` decides both (`services/api/src/hakuba_api/ranking.py`): it gives the ranking's own `new_snow` sort
  only what was reported today, never the model, and asks it to break ties by lifts open. The page only passes over closed resorts.
- **No pick** when fewer than half the resorts have reported new snow today, or when none has any: the deepest fall may be at one
  still to report. The page and the card then say which it is.
- **A closed resort is never the pick** and has no place number: the page marks it "Closed", as the home page does, by
  `isOpen` in `/api/weather`. The next open resort in the API's order is the pick, or nobody. Unknown is not closed.
- **Older than 90 minutes** is marked as on the home page: a clock on the page, those words on `/card/today`.
- `/card/today` is the pick's card in every shape, or the valley's with "No pick today".
- The page is always the current day's. Past days are not kept, so there is no address for one.

## Checks

`apps/web/tests/share-card.test.ts` (what is said), `apps/web/tests/link-preview.test.ts` and
`apps/web/e2e/link-preview.spec.ts` (a link's tags), `apps/web/e2e/share-card.spec.ts` (every picture against the live API),
`apps/web/tests/morning-brief.test.tsx`, `services/api/tests/ranking/test_brief.py` and `apps/web/e2e/today.spec.ts` (the brief, the
last against the live API), `apps/web/e2e/share-phone.spec.ts` (an emulated iPhone, also with `--project=webkit`), and
`apps/web/e2e-prod/smoke.spec.ts` (a deploy that lost the pictures or the font does not go live).

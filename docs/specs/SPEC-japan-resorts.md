# Spec: japan-resorts

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: place-search, snow-conditions, ski-runs. Consumed by: web-app.
> Decision: [ADR-0014](../adr/0014-nationwide-catalogue-apart.md). Asked for by the owner on 2026-12-29.

## Objective

Every ski resort in Japan on the map, with search and a forecast, and its runs, lifts and reported snow where the
sources have them. Hakuba Valley keeps everything it had. Shuttle buses, trips, the ranking, the 3D table, the
parchment, `/today` and the MCP tools stay Hakuba-only until someone asks for more.

## Data

`python -m hakuba_api.japan.refresh [folder]` writes both, by hand, once a season (openskidata.org allows one automated
download a day; it is about 1 GB):

- `data/japan_resorts.json`: 489 resorts in 32 prefectures, outside the ten of Hakuba Valley. A resort is a named
  OpenSkiMap area marked operating that has a downhill run or a lift on the map, or that Weathernews lists.
- `data/japan_ski_lines/<JP-xx>.json`: their runs and lifts, by prefecture. The web app loads a prefecture when it is in view.

**The count is OpenSkiMap's, not the industry's.** About 417 resorts ran in 2025. OpenSkiMap also has small municipal
hills, lists some linked areas one by one (Mitsumata, Kagura and Tashiro), and may still call a closed hill operating.

A Weathernews spot goes to the nearest area within 2.5 km: 365 spots, 362 resorts. Only the spot's id is kept. The other
127 resorts have no report. Ids stay the same between refreshes (matched by OpenSkiMap id), so links keep working.
The validator checks ids, names, that each place is in Japan, and that every line belongs to a resort.

## Interface

| Endpoint | Gives |
|---|---|
| `GET /api/japan/resorts` | the catalogue |
| `GET /api/japan/ski-lines/{JP-xx}` | runs and lifts of a prefecture |
| `GET /api/japan/snow` | reported depth and how much is open, per Weathernews spot, from one request to its list |
| `GET /api/japan/resorts/{id}/forecast` | ski days, built as for Hakuba from Weathernews and Open-Meteo |
| `GET /api/places/suggest?japan=true` | search with these resorts in it ([SPEC-place-search](SPEC-place-search.md) v1.19) |

In search results and map dots their ids start with `jp:`. The page's link is `?jp=<id>`, without it.

## Behaviour

- **Flat map only.** A button beside the table's shows all Japan, and leads back when the map is away from Hakuba. On the
  3D table of a small phone (under 400 × 640) it is hidden: there is no room beside "Search · Today".
- **Dots:** blue when some runs are open, grey when none are, hollow when nobody says. Names and depths appear as they fit.
  Below zoom 8 Hakuba is one button ([SPEC-web-app](SPEC-web-app.md) v1.52). Runs and lifts are drawn from zoom 10.
- **A card** has what is open, the reported depth (a span when the areas differ) with its source and time, each area, the
  forecast, heights, lifts and runs, and links to the resort's site and Google Maps.
- **Unknown is said, never guessed.** No report is "Not known if open" and "—", not closed and not 0 cm. A failed source
  is named as failed and leaves the rest of the card.
- **No trips.** The From and To boxes neither offer nor ask for these resorts.

## Acceptance criteria

- [x] Searching "niseko" gives Niseko United; its card opens on the flat map, and its link opens the same card.
- [x] With all Japan in view, each resort is a dot; a tap opens the nearest one.
- [x] A resort without a report shows no depth and no open or closed claim.
- [x] The evals, the MCP tools and the From and To boxes get the answers they got before.
- [x] No test calls a live source.

## Known limits

- The forecast needs the resort's mapped heights for Open-Meteo. Without them only Weathernews answers, if it lists the resort.
- Snow surface (SURF&SNOW) and lift-by-lift status aren't read. Relief shading covers Hakuba only.
- The dots can't be reached by keyboard; search finds the same resorts.
- These resorts can't be saved, and aren't in the offline pack.

## Boundaries

- Ask first: trips or buses outside Hakuba, another snow source, a refresh on a schedule.
- Never: add these resorts to `data/resorts.json`, or copy Weathernews' texts.

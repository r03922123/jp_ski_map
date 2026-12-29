# ADR-0014: Keep the nationwide resorts in a catalogue of their own

## Status

Accepted. The owner asked for all ski resorts in Japan on 2026-12-29; this is how it was built.

## Date

2026-12-29

## Context

The app had ten resorts, each checked by hand: access points, ticket prices, shuttle stops. The ranking, buses, 3D table,
parchment, `/today`, the MCP tools and the frozen search evals all read `data/resorts.json` and take every row in it as a
place a trip can go to. OpenSkiMap has 489 more, with names, runs, lifts and heights, but none of the rest.

## Decision

- The 489 live in `data/japan_resorts.json`, in a lighter model, behind `/api/japan/*`. `data/resorts.json` doesn't change.
- Search includes them only when asked (`japan=true`), which only the map's own box does.
- Snow comes from Weathernews' one list for the whole country; the forecast is asked for one resort at a time, when its
  card opens.
- Runs and lifts are split by prefecture (4.4 MB in all).

## Alternatives

- **One catalogue with a region field.** `resorts.json` has the field, but each consumer would need a filter, and one
  forgotten would rank Niseko against Happo-One or offer a bus to it.
- **A database.** 5 MB of data that changes once a season doesn't need one.
- **Asking OpenSkiMap live.** Slower, and its terms for automated use are narrow.

## Consequences

- Nothing Hakuba-only had to change, and its evals keep their scores.
- There are two resort models. Taking buses to a second region means moving that region's resorts into the first one, by hand.
- The 3D table and the parchment came later the same day without that: they need a place, lines and a depth, which the
  light model has.

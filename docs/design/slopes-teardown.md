# Slopes teardown

What the ski app Slopes solves on each screen, and what we take from it. Checked on 2026-12-22 from its
[App Store screenshots](https://apps.apple.com/us/app/slopes-ski-snowboard/id643351983) and
[website](https://getslopes.com); we did not use the app itself, so motion and empty states are unknown. Its images
are not copied here because this repo is public.

| Screen | What is on it | Problem it solves |
|---|---|---|
| Map | Terrain fills the screen; runs and lifts are the brightest lines; controls float; a short sheet holds search, four actions and one line of numbers | "Where am I, what is around me?" without leaving the map |
| Resort | Name, a row of actions, then one row of facts (share open, vertical, trails, base height), then the forecast | "Is it worth going?" answered in the first screen |
| Weather | Snow is split into last night + daytime = total, with a likely range; four time blocks; then a multi-day outlook with overnight and daytime in two tones | "When does the snow fall, and is it there for first lift?" A calendar day hides this |
| Map layers | One list of overlays, each with a small picture, and its scale inside the row | Reading an overlay without hunting for a legend |

## Principles we take

1. **A ski day is not a calendar day.** Overnight snow and daytime snow are separate numbers.
2. **One size step between a number and its label.** The number is large, the label is small and quiet.
3. **The map stays full-bleed.** Panels float on it and never cut it into a column.
4. **Runs outrank the base map.** Terrain is calm, so difficulty colours carry the meaning.
5. **A forecast shows its uncertainty.** Slopes prints a range; we name the source and label model values.

## What we do differently

- Every number has its source and time directly under it, because our depths come from resorts and our snowfall from
  a model.
- A missing value is "—". We never fill it with 0 or a guess.
- Difficulty uses the Japanese colours: green, red, black.
- Hakuba only: no recording, friends or leaderboards.

## Not copied

Its name, icon, photos, typeface, button colours, wording and card layout are its own. We take the principles above
and draw our own screens.

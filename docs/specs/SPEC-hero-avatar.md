# Spec: hero-avatar v2 (static rider avatar)

> Module of [SPEC.md](SPEC.md). Depends on: `game-theme`, `progression`. Consumed by: `web-app`. Status: current.

Use one bundled Monta Bear illustration for the map badge and rider markers.
There is no upload, avatar editor, generation endpoint or Gemini client.
Ignore previously stored custom portraits while keeping stamps, stats and quests.
Check for a local image, no creation control, an absent API schema path and
a rejected legacy POST. The removed Gemini design is [in git history](https://github.com/r03922123/jp_ski_map/blob/f2d6a83/docs/specs/SPEC-hero-avatar.md).

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

/**
 * Bus answers computed by the real query over the transcribed 2025-26 timetables for
 * Friday 2026-03-20 (review simulated), served in place of /api/bus/options and
 * /api/bus/to-place so a test doesn't depend on the live timetables.
 */
export const MARCH_20 = readFileSync(
  "e2e/fixtures/bus-options-2026-03-20.json",
  "utf8",
);
export const BACK_MARCH_20 = readFileSync(
  "e2e/fixtures/bus-to-place-2026-03-20.json",
  "utf8",
);

/** The season the fixtures were computed from (data/bus/timetables/2025-26). */
const SEASON_2025_26 = { start: "2025-12-13", end: "2026-03-31" };

/**
 * Make 2026-03-20 a day the "Leave after" box accepts, whatever today is.
 *
 * The box stays inside the live season and never goes before today (#202,
 * `departRange`), so typing 2026-03-20 after that season would be pulled to another
 * day, and a chosen fixture bus would then belong to no trip. Fixing the browser's clock
 * on that morning and answering /api/bus/season with the fixtures' own season keeps
 * every input of the test on the fixture day.
 */
export async function onFixtureDay(
  page: Page,
  now = new Date("2026-03-20T07:00:00+09:00"),
) {
  await page.clock.setFixedTime(now);
  await page.route("**/api/bus/season", (route) =>
    route.fulfill({ json: SEASON_2025_26 }),
  );
}

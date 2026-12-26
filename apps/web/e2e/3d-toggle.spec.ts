import { expect, test } from "@playwright/test";
import { fixDay } from "./fixed-day";
import { reportFrames, watchFrames } from "./frame-gaps";

type DevMap = {
  getPitch(): number;
  getTerrain(): { source?: string; exaggeration?: number } | null | undefined;
};

test.beforeEach(({ page }) => watchFrames(page));
test.afterEach(({ page }, info) => reportFrames(page, info));

test("the 3D toggle stands the table up at 60 degrees and lays it flat again", async ({
  page,
}) => {
  // Headless Chromium uses SwiftShader software WebGL, where 3D terrain drape
  // rendering at pitch 55 takes ~30-60s across incoming DEM and vector tiles.
  test.setTimeout(300_000);

  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));

  await fixDay(page);
  await page.goto("/");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 15_000,
  });

  const hasDevMap = process.env.E2E_PROD !== "1";
  const readMapState = () =>
    page.evaluate(() => {
      const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
      return {
        pitch: map.getPitch(),
        terrain: map.getTerrain() ?? null,
      };
    });

  await page.getByRole("button", { name: "Map layers" }).click();
  const toggle = page.locator("button[data-3d-toggle]");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveText("3D");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");

  if (hasDevMap) {
    const initial = await readMapState();
    expect(initial.pitch).toBeCloseTo(0, 1);
    expect(initial.terrain).toBeNull();
  }

  // Turn 3D on
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  if (hasDevMap) {
    await expect
      .poll(async () => (await readMapState()).terrain, {
        timeout: 90_000,
        intervals: [500, 1_000],
      })
      .toMatchObject({ source: "terrain", exaggeration: 1.5 });
    await expect
      .poll(async () => (await readMapState()).pitch, {
        timeout: 90_000,
        intervals: [500, 1_000],
      })
      .toBeCloseTo(60, 0);
  }

  // Turn 3D off
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");

  if (hasDevMap) {
    await expect
      .poll(async () => (await readMapState()).terrain, {
        timeout: 90_000,
        intervals: [500, 1_000],
      })
      .toBeNull();
    await expect
      .poll(async () => (await readMapState()).pitch, {
        timeout: 90_000,
        intervals: [500, 1_000],
      })
      .toBeCloseTo(0, 0);
  }

  expect(errors).toEqual([]);
});

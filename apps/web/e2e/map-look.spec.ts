import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";

/**
 * How the map itself looks (Phase 2, Step 2): three fixed viewpoints, bare of markers and
 * panels, against baselines in map-look.spec.ts-snapshots/. A change of public/map/style.json
 * or the run colours shows here; after an intended one, rerun with --update-snapshots and
 * look at the new pictures. The tiles are live, so an upstream map edit can show too.
 */
const VIEWPOINTS = {
  "happo-summit": { center: [137.806, 36.6985], zoom: 13.2 },
  goryu: { center: [137.833, 36.6625], zoom: 13.2 },
  village: { center: [137.8605, 36.6985], zoom: 13.6 },
} as const;

type DevMap = {
  jumpTo(o: { center: readonly [number, number]; zoom: number }): void;
  once(event: "idle", done: () => void): void;
  setLayoutProperty(layer: string, name: string, value: string): void;
};

async function bareMap(page: Page, view: (typeof VIEWPOINTS)["village"]) {
  devOnly("moves the map through window.__hakubaMap");
  await page.goto("/");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
  await page.addStyleTag({
    content: `body *:not(.maplibregl-map, .maplibregl-map *, :has(.maplibregl-map)) { visibility: hidden !important }
      .maplibregl-marker, .maplibregl-control-container { display: none !important }`,
  });
  await page.evaluate(async (to) => {
    const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
    // today's snow glow is live data, not the map's look
    map.setLayoutProperty("snow-depth-glow", "visibility", "none");
    const idle = new Promise<void>((done) => map.once("idle", done));
    map.jumpTo(to);
    await idle;
  }, view);
}

test.use({ viewport: { width: 800, height: 560 } });

for (const [name, view] of Object.entries(VIEWPOINTS))
  test(`the map at ${name} looks as approved`, async ({ page }) => {
    await bareMap(page, view as (typeof VIEWPOINTS)["village"]);
    await expect(page).toHaveScreenshot(`${name}.png`, {
      maxDiffPixelRatio: 0.02,
      timeout: 15_000,
    });
  });

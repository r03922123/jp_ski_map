import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { open, settled } from "./fixed-day";
import { GPU, tableLit, tableSeen } from "./table-state";

/** The table alone fills the window at every shape of it (SPEC-hakuba-table T10). */
test.skip(process.platform !== "darwin", "needs the Mac's graphics");
devOnly("reads the camera through window.__hakubaMap");
test.use({
  ...GPU,
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

type Box = { name: string; l: number; t: number; r: number; b: number };
const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.locator(selector).evaluateAll((els) =>
    els
      .map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        const name =
          (el as HTMLElement).dataset.resortMarker ??
          el.getAttributeNames().find((n) => n.startsWith("data-")) ??
          el.className;
        return { name, l: left, t: top, r: right, b: bottom };
      })
      .filter((r) => r.r > r.l && r.b > r.t),
  );
const LABELS = "[data-resort-marker]";
const PLATES =
  "[data-map-buttons], [data-table-now], [data-panels-back], .maplibregl-ctrl-group";

/** Every pair that lies over one another, and every label that is cut by the window. */
async function collisions(page: Page) {
  const [labels, plates] = [
    await boxes(page, LABELS),
    await boxes(page, PLATES),
  ];
  expect(labels).toHaveLength(10);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const hit = (a: Box, b: Box) =>
    a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1;
  const all = [...labels, ...plates];
  return [
    ...all.flatMap((a, i) =>
      all
        .slice(i + 1)
        .filter((b) => hit(a, b))
        .map((b) => `${a.name} over ${b.name}`),
    ),
    ...labels
      .filter((a) => a.l < 0 || a.t < 0 || a.r > width || a.b > height)
      .map((a) => `${a.name} is cut`),
  ];
}

/** Where the model's ground runs to: whether it is under a point of the window. */
const onModel = (page: Page, points: [number, number][]) =>
  page.evaluate((points) => {
    const map = (
      window as unknown as {
        __hakubaMap: {
          unproject(p: [number, number]): { lng: number; lat: number };
        };
      }
    ).__hakubaMap;
    return points.map((p) => {
      const { lng, lat } = map.unproject(p);
      return lng > 137.7026 && lng < 137.9883 && lat > 36.5449 && lat < 36.8445;
    });
  }, points);

const PHONES = {
  "iPhone 18 Pro on its side": [874, 338],
  "iPhone 14 on its side": [844, 390],
  "a big iPhone on its side": [932, 382],
  "a small phone on its side": [667, 331],
} as const;

for (const [name, [width, height]] of Object.entries(PHONES)) {
  test.describe(name, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });
    test("the model runs from edge to edge, with every label to be read", async ({
      page,
    }) => {
      await open(page);
      await tableLit(page);
      await expect.poll(() => collisions(page)).toEqual([]);
      const low = height * 0.72;
      expect(
        await onModel(page, [
          [2, low],
          [width / 2, low],
          [width - 2, low],
        ]),
      ).toEqual([true, true, true]);
      // one line, not a card, where every pixel of height counts
      const [plate] = await boxes(page, "[data-table-now]");
      expect(plate.b - plate.t).toBeLessThanOrEqual(48);
      expect(plate.b).toBeGreaterThanOrEqual(height - 16);
    });
  });
}

// 402 px high from the home screen, 292 under Safari's bar and its tabs
for (const height of [402, 292])
  test.describe(`an iPhone with a camera island, ${height} px high`, () => {
    test.use({
      viewport: { width: 874, height },
      isMobile: true,
      hasTouch: true,
    });
    test("only the mountains run on under the island", async ({ page }) => {
      await page.addInitScript(() =>
        document.addEventListener("DOMContentLoaded", () => {
          const style = document.createElement("style");
          style.textContent =
            ":root { --safe-left: 62px !important; --safe-right: 62px !important; --safe-bottom: 20px !important; }";
          document.head.append(style);
        }),
      );
      await open(page);
      await expect.poll(() => collisions(page)).toEqual([]);
      for (const box of await boxes(page, PLATES)) {
        expect(box.r, box.name).toBeLessThanOrEqual(874 - 62);
        expect(box.l, box.name).toBeGreaterThanOrEqual(62);
        expect(box.b, box.name).toBeLessThanOrEqual(height - 20);
      }
      // it ends 51 px in, on the side the phone was turned to
      for (const label of await boxes(page, LABELS)) {
        expect(label.l, label.name).toBeGreaterThanOrEqual(51);
        expect(label.r, label.name).toBeLessThanOrEqual(874 - 51);
      }
      // beside the island the table's far corner may show, over the resorts
      const low = height * 0.86;
      expect(
        await onModel(page, [
          [2, low],
          [872, low],
        ]),
      ).toEqual([true, true]);
    });
  });

// upright, as Safari and the home screen show it
for (const [width, height] of [
  [320, 568],
  [375, 547],
  [402, 714],
  [402, 874],
])
  test.describe(`upright, ${width} × ${height}`, () => {
    test.use({
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
    });
    test("the model fills the width, with every label to be read", async ({
      page,
    }) => {
      await open(page);
      await tableLit(page);
      await expect.poll(() => collisions(page)).toEqual([]);
      const [plate] = await boxes(page, "[data-table-now]");
      const points = [height / 2, plate.t].flatMap((y): [number, number][] => [
        [2, y],
        [width - 2, y],
      ]);
      expect(await onModel(page, points)).toEqual([true, true, true, true]);
    });
  });

test.describe("other views of it", () => {
  test.use({ isMobile: true, hasTouch: true });
  test("a projection on an upright phone has every label whole", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await open(page);
    await page.locator("[data-now=lifts]").click();
    await expect(page.locator("[data-projection-legend]")).toBeVisible();
    await settled(page);
    await expect
      .poll(async () =>
        (await boxes(page, LABELS))
          .filter((l) => l.l < 0 || l.r > 402)
          .map((l) => l.name),
      )
      .toEqual([]);
  });
  test("beside the open panel the line stays on the screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page);
    await page.locator("[data-panels-back]").click();
    await expect(page.locator("[data-immersed]")).toHaveCount(0);
    for (const box of await boxes(page, "[data-now]"))
      expect(box.r, box.name).toBeLessThanOrEqual(844);
  });
});

test.describe("turning the phone", () => {
  test.use({
    viewport: { width: 402, height: 714 },
    isMobile: true,
    hasTouch: true,
  });
  test("frames the valley anew and keeps the light", async ({ page }) => {
    await open(page);
    await tableLit(page);
    await page.setViewportSize({ width: 874, height: 338 });
    await expect.poll(() => collisions(page)).toEqual([]);
    await page.setViewportSize({ width: 402, height: 714 });
    await expect.poll(() => collisions(page)).toEqual([]);
    await tableLit(page);
  });
});

test("the light comes back after a busy moment, and stays away on a slow device", async ({
  page,
}) => {
  await open(page);
  await tableLit(page);
  const canvas = page.locator("canvas[data-table-light]");
  const busy = (ms: number) =>
    page.evaluate((ms) => {
      const end = performance.now() + ms;
      const hog = () => {
        const until = performance.now() + 90;
        while (performance.now() < until);
        if (performance.now() < end) requestAnimationFrame(hog);
      };
      requestAnimationFrame(hog);
    }, ms);
  for (const after of ["all", "off"]) {
    await busy(1_500);
    await expect(canvas).toHaveAttribute("data-lit", "off");
    await page.waitForTimeout(after === "off" ? 7_000 : 0);
    await expect(canvas).toHaveAttribute("data-lit", after, {
      timeout: 15_000,
    });
  }
});

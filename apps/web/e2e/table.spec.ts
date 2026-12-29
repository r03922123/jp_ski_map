import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { fixDay } from "./fixed-day";
import { GPU, tableSeen } from "./table-state";

/**
 * The Hakuba table (SPEC-hakuba-table): its modes, camera, projections and frame guard.
 * How it looks is in table-look.spec.ts.
 */
type DevMap = {
  getPitch(): number;
  getZoom(): number;
  getTerrain(): object | null;
  getCenter(): { lng: number; lat: number };
  on(event: "render", done: () => void): void;
};
const cam = (page: Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
    return {
      pitch: map.getPitch(),
      zoom: map.getZoom(),
      terrain: map.getTerrain() !== null,
    };
  });
const main = (page: Page) => page.locator("main");
const open = async (page: Page, url = "/") => {
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
};
const phone = { viewport: { width: 390, height: 844 } };
const switchView = (page: Page) => page.locator("[data-view-switch]");

test.describe.configure({ timeout: 120_000 });
test.use(GPU);

/** Until the camera has stopped. */
const still = (page: Page) =>
  expect
    .poll(async () => {
      const before = (await cam(page)).zoom;
      await page.waitForTimeout(300);
      return Math.abs((await cam(page)).zoom - before);
    })
    .toBeLessThan(0.001);

test.describe("on a device that keeps up", () => {
  test.use({
    ...phone,
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, "full")),
  });

  test("a searched resort's card and the way back to today stay in the side panel", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    await page.getByRole("button", { name: "Search · Today" }).click();
    await page.getByRole("button", { name: "Show less" }).click();
    await page
      .getByRole("combobox", { name: "Search hotel or place" })
      .fill("iwatake");
    await page
      .getByRole("option", { name: /Iwatake/ })
      .first()
      .click();
    // over the table the panel is short: the card used to hang out of it, over the map
    const last = page.getByRole("button", { name: "Show all of today" });
    await expect(last).toBeVisible({ timeout: 30_000 });
    await expect(async () => {
      const panel = await page.locator("[data-sheet]").boundingBox();
      const row = await last.boundingBox();
      if (!panel || !row) throw new Error("not laid out");
      expect(row.y + row.height).toBeLessThanOrEqual(
        panel.y + panel.height + 1,
      );
    }).toPass({ timeout: 5_000 });
  });

  test.describe("with a finger", () => {
    test.use({ hasTouch: true, isMobile: true });

    test("a tap opens the resort whose label is under it, whatever lies beneath", async ({
      page,
    }) => {
      devOnly("reads the map's camera");
      await open(page);
      await still(page);
      const labels = page.locator("[data-resort-marker]");
      await expect(labels).toHaveCount(10);
      // a label stands above its own place on the map, often over another resort's
      const at = await labels.evaluateAll((all) =>
        all.map((label) => {
          const { x, y, width, height } = label.getBoundingClientRect();
          const hit = document.elementsFromPoint(x + width / 2, y + height / 2);
          return {
            pressed: hit[0]?.closest("[data-resort-marker]") === label,
            others: hit.filter(
              (el) => el.matches(".maplibregl-marker") && !el.contains(label),
            ).length,
          };
        }),
      );
      expect(at).toEqual(Array(10).fill({ pressed: true, others: 0 }));

      await page.locator("[data-resort-marker='happo-one']").tap();
      await expect(page).toHaveURL(/area=happo-one/);
    });
  });

  test("planning is on the table, and picking a resort to go to opens the field map", async ({
    page,
  }) => {
    await open(page);
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect(page.locator("[data-resort-marker]")).toHaveCount(10);

    await page.locator("[data-resort-marker='happo-one']").click();
    const card = page.locator("[data-map-card]");
    await expect(card).toBeVisible();
    await expect(main(page)).toHaveAttribute("data-map-view", "table");

    await card.getByRole("button", { name: "Go here" }).click();
    await expect(main(page)).toHaveAttribute("data-map-view", "field");
    await expect(page).toHaveURL(/resort=happo-one/);
    await expect(page).not.toHaveURL(/view=/);

    // back by hand, which the link keeps
    await switchView(page).click();
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect(page).toHaveURL(/view=table/);
    await page.reload();
    await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
      timeout: 60_000,
    });
    // still so once the linked resort has loaded, and the map is stood up for it
    await expect(
      page.locator("[data-resort-marker='happo-one'][aria-pressed=true]"),
    ).toBeVisible();
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect(page).toHaveURL(/view=table/);
    if (!process.env.E2E_PROD)
      await expect.poll(async () => (await cam(page)).pitch).toBeCloseTo(60, 0);
  });

  test("a shared link opens in its mode", async ({ page }) => {
    await open(page, "/?view=field");
    await expect(main(page)).toHaveAttribute("data-map-view", "field");
    await switchView(page).click();
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect(page).not.toHaveURL(/view=/);
  });

  test("a resort opens its region; its link, the way back and Back all hold", async ({
    page,
  }) => {
    devOnly("reads the camera through window.__hakubaMap");
    await open(page);
    const valley = (await cam(page)).zoom;
    await page.locator("[data-resort-marker='happo-one']").click();
    const card = page.locator("[data-map-card]");
    await expect(card).toBeVisible();
    await expect(page).toHaveURL(/area=happo-one/);
    await expect
      .poll(async () => (await cam(page)).zoom)
      .toBeGreaterThan(valley + 1);
    expect((await cam(page)).pitch).toBeCloseTo(60, 0);
    await expect(main(page)).toHaveAttribute("data-map-view", "table");

    // the card may go; the region stays, and grows into the room
    await still(page);
    const near = (await cam(page)).zoom;
    await card.getByRole("button", { name: /close/i }).first().click();
    await expect(card).toHaveCount(0);
    await expect
      .poll(async () => (await cam(page)).zoom)
      .toBeGreaterThan(near + 0.1);
    await expect(page).toHaveURL(/area=happo-one/);

    // the link opens the same region
    await page.reload();
    await expect(page.locator("main[data-map-loaded='true']")).toBeAttached();
    await expect(card).toBeVisible();
    await expect
      .poll(async () => (await cam(page)).zoom, { timeout: 15_000 })
      .toBeCloseTo(near, 1);

    await page.getByRole("button", { name: "Whole valley" }).click();
    await expect(page).not.toHaveURL(/area=/);
    await expect(card).toHaveCount(0);
    await expect(
      page.locator("[data-resort-marker='happo-one']"),
    ).toBeFocused();
    await expect
      .poll(async () => (await cam(page)).zoom)
      .toBeCloseTo(valley, 1);

    // and so does the browser's own Back
    await page.locator("[data-resort-marker='goryu']").click();
    await expect(page).toHaveURL(/area=goryu/);
    await page.goBack();
    await expect(page).not.toHaveURL(/area=/);
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect
      .poll(async () => (await cam(page)).zoom)
      .toBeCloseTo(valley, 1);
  });

  for (const [name, size] of Object.entries({
    phone: { width: 390, height: 844 },
    desktop: { width: 1440, height: 900 },
  }))
    test(`every resort's region holds all its runs and lifts, clear of the panels (${name})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      devOnly("projects the lines through window.__hakubaMap");
      await open(page);
      const { features } = await (
        await page.request.get("/api/ski-lines")
      ).json();
      const resorts = await (await page.request.get("/api/resorts")).json();
      expect(resorts).toHaveLength(10);
      for (const { id } of resorts) {
        await open(page, `/?mode=walk&area=${id}`);
        await expect(page.locator("[data-map-card]")).toBeVisible();
        const points = features
          .filter(
            (f: { properties: { resortId: string } }) =>
              f.properties.resortId === id,
          )
          .flatMap(
            (f: { geometry: { type: string; coordinates: unknown[] } }) =>
              f.geometry.type === "LineString"
                ? f.geometry.coordinates
                : f.geometry.coordinates[0],
          );
        const share = () =>
          page.evaluate(
            (all) => {
              const map = (
                window as unknown as {
                  __hakubaMap: {
                    project(p: [number, number]): { x: number; y: number };
                    isMoving(): boolean;
                  };
                }
              ).__hakubaMap;
              if (map.isMoving()) return 0;
              const card = document
                .querySelector("[data-map-card]")
                ?.getBoundingClientRect() as DOMRect;
              // the card is under the map on a phone, beside it from md
              const beside = innerWidth >= 768;
              const left = beside ? card.right : 0;
              const bottom = beside ? innerHeight : card.top;
              const seen = all.filter((p) => {
                const { x, y } = map.project(p);
                return x > left && x < innerWidth && y > 0 && y < bottom;
              });
              return seen.length / all.length;
            },
            points as [number, number][],
          );
        await expect
          .poll(share, { message: id, timeout: 15_000 })
          .toBeGreaterThan(0.97);
      }
    });

  test("a pin dropped in a region stays in view; closing it shows the region again", async ({
    page,
  }) => {
    devOnly("reads the camera through window.__hakubaMap");
    await open(page, "/?mode=walk&area=happo-one");
    const card = page.locator("[data-map-card]");
    await expect(card).toBeVisible();
    await still(page);
    const at = () =>
      page.evaluate(() => {
        const { lng, lat } = (
          window as unknown as { __hakubaMap: DevMap }
        ).__hakubaMap.getCenter();
        return `${lng.toFixed(4)},${lat.toFixed(4)}`;
      });
    const region = await at();
    await page.mouse.move(60, 400);
    await page.mouse.down();
    await page.waitForTimeout(900);
    await page.mouse.up();
    await expect(card).not.toContainText("Full report");
    await page.waitForTimeout(1_500); // past the sheet's settling, when a region is framed
    expect(await at()).not.toBe(region);
    await card.getByRole("button", { name: /close/i }).first().click();
    await expect(
      page.getByRole("button", { name: "Whole valley" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/area=happo-one/);
  });

  test("Go here from the full report in a region leaves Back in step", async ({
    page,
  }) => {
    await open(page, "/?mode=walk&area=happo-one");
    const card = page.getByRole("group", {
      name: "Hakuba Happo-One Snow Resort",
    });
    await card.getByRole("button", { name: "Full report" }).click();
    await expect(card).toContainText("Downhill runs");
    await card.getByRole("button", { name: "Go here" }).click();
    await expect(page).toHaveURL(/resort=happo-one/);
    await expect(page).not.toHaveURL(/area=/);
    await expect(main(page)).toHaveAttribute("data-map-view", "field");
    // the next thing opened closes with one Back, and the trip stays
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Map layers" }).click();
    const toggle = page.locator("button[data-3d-toggle]");
    await expect(toggle).toBeVisible();
    await page.goBack();
    await expect(toggle).toHaveCount(0);
    await expect(page).toHaveURL(/resort=happo-one/);
  });

  test("every label is whole: none under another or a button", async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator("[data-snow-badge]").first()).toBeVisible();
    const overlaps = () =>
      page.evaluate(() => {
        const boxes = [
          ...document.querySelectorAll(
            "[data-resort-marker], [data-map-controls] > *, .maplibregl-ctrl-group",
          ),
        ].map((el) => el.getBoundingClientRect());
        const hits: number[][] = [];
        for (let a = 0; a < boxes.length; a++)
          for (let b = a + 1; b < boxes.length; b++)
            if (
              boxes[a].left < boxes[b].right - 1 &&
              boxes[a].right > boxes[b].left + 1 &&
              boxes[a].top < boxes[b].bottom - 1 &&
              boxes[a].bottom > boxes[b].top + 1
            )
              hits.push([a, b]);
        return hits;
      });
    await expect.poll(overlaps, { timeout: 15_000 }).toEqual([]);
  });

  test("a still table is not drawn again", async ({ page }) => {
    devOnly("counts frames through window.__hakubaMap");
    await open(page);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2_000);
    const frames = await page.evaluate(async () => {
      const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
      let n = 0;
      map.on("render", () => n++);
      await new Promise((done) => setTimeout(done, 3_000));
      return n;
    });
    expect(frames).toBeLessThanOrEqual(2);
  });

  test("the shuttle layer rests while the map flies, and follows a hand", async ({
    page,
  }) => {
    devOnly("reads the dev map handle");
    await open(page);
    await page.getByRole("button", { name: "Map layers" }).click();
    await page.locator("button[data-projection=buses]").click();
    /** Whether the layer shows at rest, in the middle of a move and after it; and how often it
     * was drawn while the map moved, beside how often the map moved. */
    const turn = (byHand: boolean) =>
      page.evaluate(async (byHand) => {
        type Turning = {
          getBearing(): number;
          easeTo(to: object, by?: object): void;
          on(event: "move", heard: () => void): void;
          off(event: "move", heard: () => void): void;
          once(event: "moveend", heard: () => void): void;
        };
        const map = (window as unknown as { __hakubaMap: Turning }).__hakubaMap;
        const canvas = document.querySelector<HTMLCanvasElement>(
          "canvas[data-bus-pulses]",
        );
        const ctx = canvas?.getContext("2d");
        if (!canvas?.width || !ctx) return null;
        const shows = () =>
          ctx
            .getImageData(0, 0, canvas.width, canvas.height)
            .data.some((v) => v > 0);
        const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
        const before = shows();
        let moves = 0;
        let draws = 0;
        const moved = () => {
          moves++;
        };
        // every drawing starts by wiping the canvas
        const wipe = ctx.clearRect;
        ctx.clearRect = (...box) => {
          draws++;
          wipe.apply(ctx, box);
        };
        map.on("move", moved);
        const ended = new Promise<void>((r) => map.once("moveend", r));
        map.easeTo(
          { bearing: map.getBearing() + 20, duration: 1500 },
          byHand ? { originalEvent: new Event("wheel") } : undefined,
        );
        await wait(800);
        const during = shows();
        await ended;
        map.off("move", moved);
        ctx.clearRect = wipe;
        await wait(1000);
        return { before, during, after: shows(), moves, draws };
      }, byHand);
    await expect(async () => {
      expect((await turn(false))?.before).toBe(true);
    }).toPass({ timeout: 20_000 });
    expect(await turn(false)).toMatchObject({
      before: true,
      during: false,
      after: true,
    });
    const hand = await turn(true);
    expect(hand).toMatchObject({ before: true, during: true, after: true });
    // about every second move; the buses' own steps, two a second, are far fewer
    expect(hand?.draws).toBeGreaterThan((hand?.moves ?? 0) / 4);
  });

  test("one projection at a time, with its source in a card", async ({
    page,
  }) => {
    await open(page);
    const pick = async (id: string) => {
      await page.getByRole("button", { name: "Map layers" }).click();
      await page.locator(`button[data-projection=${id}]`).click();
    };
    const legend = page.locator("[data-projection-legend]");
    await pick("snow");
    await expect(legend).toHaveAttribute("data-projection-legend", "snow");
    await expect(legend).toContainText(/Updated|Model estimate/);
    await expect(page.locator("[data-projected=snow]")).toHaveCount(10);
    for (const text of await page
      .locator("[data-projected=snow]")
      .allInnerTexts())
      expect(text).toMatch(/^((<1|\d+) cm( est\.)?|—)$/);

    // the bus lines hide the depths, not what is projected
    const snow = page.locator("[data-projected=snow]");
    const before = await snow.allInnerTexts();
    await page.getByRole("button", { name: "Map layers" }).click();
    await page.getByRole("button", { name: "Bus lines" }).click();
    expect(await snow.allInnerTexts()).toEqual(before);
    await page.getByRole("button", { name: "Bus lines" }).click();
    await page.getByRole("button", { name: "Map layers" }).click();

    // a card stands where the legend was: no estimate is left without its name
    await page.locator("[data-resort-marker='happo-one']").click();
    await expect(page.locator("[data-map-card]")).toBeVisible();
    await expect(snow).toHaveCount(0);
    await page.getByRole("button", { name: "Whole valley" }).click();
    await expect(snow).toHaveCount(10);

    await pick("lifts");
    await expect(legend).toHaveCount(1);
    await expect(legend).toHaveAttribute("data-projection-legend", "lifts");
    for (const text of await page
      .locator("[data-projected=lifts]")
      .allInnerTexts())
      expect(text).toMatch(/^(\d+\/\d+|—)$/);

    await pick("buses");
    await expect(page.locator("canvas[data-bus-pulses]")).toBeAttached();
    await expect(legend).toContainText("not by GPS");

    await pick("sun");
    const sun = legend.locator("[data-sun-position]");
    await expect(sun).toBeVisible();
    // the API's own angle for that hour, rounded
    const response = await page.request.get("/api/snow/ski-days");
    const happo = (await response.json()).find(
      (d: { resortId: string }) => d.resortId === "happo-one",
    );
    const i = happo.hours.findIndex(
      (h: { sun: { altitudeDeg: number } }) => h.sun.altitudeDeg > 10,
    );
    await legend.getByRole("slider").fill(String(i));
    await expect(sun).toContainText(
      `Sun ${Math.round(happo.hours[i].sun.altitudeDeg)}° up`,
    );
    await legend.getByRole("button", { name: "Turn this layer off" }).click();
    await expect(legend).toHaveCount(0);
  });
});

test.describe("a device nobody has judged yet", () => {
  test.use({
    ...phone,
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, null, false)),
  });

  test("keeps the table when its frames are quick", async ({ page }) => {
    devOnly("reads the camera through window.__hakubaMap");
    await open(page);
    // the entry, a flight to a resort and the way back: three moves the guard times
    await expect.poll(async () => (await cam(page)).pitch).toBeCloseTo(60, 0);
    await still(page);
    const valley = (await cam(page)).zoom;
    await page.locator("[data-resort-marker='happo-one']").click();
    await expect.poll(async () => (await cam(page)).zoom).toBeGreaterThan(11);
    await page.getByRole("button", { name: "Whole valley" }).click();
    await expect
      .poll(async () => (await cam(page)).zoom)
      .toBeCloseTo(valley, 1);
    await expect(main(page)).toHaveAttribute("data-table-look", "auto");
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
  });
});

test.describe("on a computer", () => {
  test.use({
    viewport: { width: 1280, height: 800 },
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, "full")),
  });

  test("the panel is a small card on the table, all of it a click away", async ({
    page,
  }) => {
    await fixDay(page); // a morning with buses: after the last one there is no countdown
    await open(page);
    const panel = page.locator("[data-sheet]");
    const height = async () => (await panel.boundingBox())?.height ?? 0;
    // asked for, it opens on all of today
    await page.getByRole("button", { name: "Search · Today" }).click();
    await expect.poll(height).toBeGreaterThan(500);
    await page.getByRole("button", { name: "Show less" }).click();
    await expect.poll(height).toBeLessThan(260);
    await expect(page.locator("[data-departure-mins]").first()).toBeVisible();
    await page.getByRole("button", { name: "Show all of today" }).click();
    await expect.poll(height).toBeGreaterThan(500);
    await page.getByRole("button", { name: "Show less" }).click();
    await expect.poll(height).toBeLessThan(260);
    // the field map has the whole panel
    await switchView(page).click();
    await expect.poll(height).toBeGreaterThan(500);
  });
});

test.describe("the first visit", () => {
  test.use({
    ...phone,
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, "full", false)),
  });

  test("comes down from above to the valley once, not again on a return", async ({
    page,
  }) => {
    devOnly("reads the camera through window.__hakubaMap");
    const pitchAtLoad = () =>
      page.evaluate(() =>
        (window as unknown as { __hakubaMap: DevMap }).__hakubaMap.getPitch(),
      );
    await open(page);
    expect(await pitchAtLoad()).toBeLessThan(55);
    await expect.poll(pitchAtLoad).toBeCloseTo(60, 0);
    await page.reload();
    await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
      timeout: 60_000,
    });
    expect(await pitchAtLoad()).toBeCloseTo(60, 0);
  });

  test.describe("with reduced motion", () => {
    test.use({ contextOptions: { reducedMotion: "reduce" } });
    test("starts on the valley itself", async ({ page }) => {
      devOnly("reads the camera through window.__hakubaMap");
      await open(page);
      expect((await cam(page)).pitch).toBeCloseTo(60, 0);
    });
  });
});

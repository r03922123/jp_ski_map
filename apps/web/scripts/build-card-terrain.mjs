// Redraws src/assets/card/<area>.jpg, the terrain on the share cards (SPEC-share-cards): the
// 3D table itself, photographed close up on each resort and over the whole valley. Nothing in
// a picture is a report: the snow and weather answers are held back, so no depth column, snowfall
// or wind is drawn, and the sun stands still. Run it after a change to the table's look, the
// terrain or data/ski_lines.json, against a dev server (it uses window.__hakubaMap):
//   node scripts/build-card-terrain.mjs http://127.0.0.1:3000 [area ...]
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const SIZE = { width: 540, height: 675 }; // stored at twice this, 4:5
// where a resort's runs and lifts stand in the picture: under the title, over the numbers
const ROOM = { left: 60, right: 480, top: 128, bottom: 440 };
const VALLEY_ROOM = { left: 25, right: 515, top: 150, bottom: 415 };
const VALLEY = { center: [137.83, 36.68], zoom: 10.3, pitch: 58, bearing: -74 };
const SUN = { azimuthDeg: 138, altitudeDeg: 17 }; // mid-morning in January
const NOW = "2027-01-15T09:30:00+09:00";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const get = async (path) => (await fetch(`${base}${path}`)).json();
const lines = (await get("/api/ski-lines")).features;
const all = ["valley", ...(await get("/api/resorts")).map((r) => r.id)];
const areas = process.argv.length > 3 ? process.argv.slice(3) : all;
const out = new URL("../src/assets/card/", import.meta.url);
mkdirSync(out, { recursive: true });

const hours = [8, 9, 10].map((h) => ({
  at: `2027-01-15T${String(h).padStart(2, "0")}:00:00+09:00`,
  sun: SUN,
}));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

for (const area of areas) {
  const context = await browser.newContext({
    viewport: SIZE,
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    localStorage.setItem("hakuba:table-look", "full");
    localStorage.setItem("hakuba:table-seen", "1");
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(NOW));
  const answer = (path, json) => page.route(path, (r) => r.fulfill({ json }));
  await answer("**/api/snow/resorts", []);
  await answer("**/api/weather", { asOf: NOW, radar: null, resorts: [] });
  await answer("**/api/snow/ski-days", [
    { resortId: "happo-one", hoursSource: "", hoursAsOf: NOW, days: [], hours },
  ]);
  await page.goto(`${base}/${area === "valley" ? "" : `?area=${area}`}`);
  await page
    .locator("canvas[data-table-light][data-lit='all']")
    .waitFor({ state: "attached", timeout: 120_000 });
  await page.addStyleTag({
    content: `body *:not(.maplibregl-map, .maplibregl-map *, :has(.maplibregl-map)) { visibility: hidden !important }
      .maplibregl-marker, .maplibregl-control-container { display: none !important }`,
  });
  const own = lines
    .filter((f) => area === "valley" || f.properties.resortId === area)
    .flatMap(({ geometry: g }) =>
      g.type === "LineString" ? g.coordinates : g.coordinates[0],
    );
  const seen = await page.evaluate(
    async ({ own, room, valley }) => {
      const map = window.__hakubaMap;
      const rest = () =>
        new Promise((done) => {
          map.once("idle", done);
          map.triggerRepaint();
        });
      for (const { id, type, layout } of map.getStyle().layers)
        if (type === "symbol" && layout?.["text-field"])
          map.setLayoutProperty(id, "visibility", "none");
      if (valley) {
        map.jumpTo(valley);
        await rest();
      }
      const seen = [];
      // in part steps: the camera stands on the ground at its centre, which moves under it
      for (let i = 0; i < 12; i++) {
        const at = own.map((c) => map.project(c));
        const [xs, ys] = [at.map((p) => p.x), at.map((p) => p.y)];
        const [l, r] = [Math.min(...xs), Math.max(...xs)];
        const [t, b] = [Math.min(...ys), Math.max(...ys)];
        seen.push(
          [l, r, t, b, map.getZoom()].map((n) => Math.round(n * 10) / 10),
        );
        const fit = Math.min(
          (room.right - room.left) / (r - l),
          (room.bottom - room.top) / (b - t),
        );
        map.panBy(
          [
            ((l + r - room.left - room.right) / 2) * 0.55,
            ((t + b - room.top - room.bottom) / 2) * 0.55,
          ],
          { animate: false },
        );
        map.jumpTo({
          zoom: Math.min(14.6, map.getZoom() + Math.log2(fit) * 0.55),
        });
        await rest();
      }
      return seen;
    },
    area === "valley"
      ? { own, room: VALLEY_ROOM, valley: VALLEY }
      : { own, room: ROOM },
  );
  await page.waitForTimeout(2500); // the light's own canvas follows the map
  writeFileSync(
    new URL(`${area}.jpg`, out),
    await page.screenshot({ type: "jpeg", quality: 78, timeout: 60_000 }),
  );
  await context.close();
  console.log(area, seen.at(-1));
}
await browser.close();

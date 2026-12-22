// Redraws public/terrain-placeholder.webp, the picture under the map until its tiles arrive:
// our own style at the opening view, land, relief and water only. Run it after a change to
// public/map/style.json, against a dev server (it uses window.__hakubaMap):
//   node scripts/build-map-placeholder.mjs http://127.0.0.1:3000
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

// The size and view .map-placeholder (globals.css) and HAKUBA_VIEW (map-config.ts) name
const FULL = { width: 2048, height: 1408 };
const STORED_WIDTH = 640;
const VIEW = { center: [137.86, 36.7], zoom: 11 };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: FULL });
// the flat map: the table has its own backdrop
await page.addInitScript(() =>
  localStorage.setItem("hakuba:table-look", "flat"),
);
await page.goto(process.argv[2] ?? "http://127.0.0.1:3000");
await page
  .locator("main[data-map-loaded='true']")
  .waitFor({ state: "attached" });
await page.addStyleTag({
  content: `body *:not(.maplibregl-map, .maplibregl-map *, :has(.maplibregl-map)) { visibility: hidden !important }
    .maplibregl-marker, .maplibregl-control-container { display: none !important }`,
});
await page.evaluate(async (view) => {
  const map = window.__hakubaMap;
  for (const { id } of map.getStyle().layers)
    if (!/^(background$|shade|water|landcover_|landuse_|park$)/.test(id))
      map.setLayoutProperty(id, "visibility", "none");
  map.jumpTo(view);
  map.triggerRepaint();
  await new Promise((done) => map.once("idle", done));
}, VIEW);
const png = (await page.screenshot()).toString("base64");
const webp = await page.evaluate(
  async ({ png, width }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.round((width * image.height) / image.width);
    const pen = canvas.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.4).split(",")[1];
  },
  { png, width: STORED_WIDTH },
);
writeFileSync(
  new URL("../public/terrain-placeholder.webp", import.meta.url),
  Buffer.from(webp, "base64"),
);
await browser.close();

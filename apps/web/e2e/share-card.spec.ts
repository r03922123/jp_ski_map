import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import type { Resort, ResortSnow } from "../src/lib/api";
import { cardFacts } from "../src/lib/share/facts";
import { readText } from "../src/lib/share/png-text";
import { GPU, tableSeen } from "./table-state";

test.use(GPU);

/**
 * The share card against the live API (SPEC-share-cards): what the picture says is what the
 * API answered and what the page shows, and never an estimate.
 */

/** The API's answer that the page got when the card was asked for. */
const answered = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith("/api/snow/resorts") && r.ok());

async function saved(page: Page, act: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), act()]);
  const png = await readFile(await download.path());
  return {
    name: download.suggestedFilename(),
    size: [png.readUInt32BE(16), png.readUInt32BE(20)],
    lines: readText(png)?.split("\n") ?? [],
  };
}

const save = (page: Page) => () =>
  page.getByRole("link", { name: "Save image" }).click();

const after = (lines: string[], label: string) =>
  lines[lines.indexOf(label) + 1];

test("Happo-One's card says what the API reports and its page shows", async ({
  page,
}) => {
  await page.goto("/?area=happo-one");
  const card = page.locator("[data-map-card]");
  await expect(card).toBeVisible();
  const [response] = await Promise.all([
    answered(page),
    card.getByRole("button", { name: "Share snow card" }).click(),
  ]);
  const snow = (await response.json()) as ResortSnow[];
  const happo = snow.find((s) => s.resortId === "happo-one");
  if (!happo) throw new Error("the API has no Happo-One");
  const dialog = page.getByRole("dialog", { name: "Share snow card" });
  await expect(dialog.locator("[data-share-picture='feed']")).toBeVisible();

  const feed = await saved(page, save(page));
  expect(feed.name).toBe("hakuba-happo-one-feed.png");
  expect(feed.size).toEqual([1080, 1350]);

  // straight from the API's fields, not through the card's own code
  const isReported = happo.newSnowSource.startsWith("Reported");
  const newSnow =
    isReported && happo.newSnowCm !== null
      ? `${Math.round(happo.newSnowCm)}`
      : "—";
  const depth = `${happo.reportedDepthCm ?? "—"}`;
  expect(after(feed.lines, "New snow today")).toBe(newSnow);
  expect(after(feed.lines, "Snow depth")).toBe(depth);
  expect(after(feed.lines, "Lifts open")).toBe(
    happo.lifts ? `${happo.lifts.open}/${happo.lifts.total}` : "—",
  );
  const clock = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-GB", {
      timeZone: "Asia/Tokyo",
      hour: "2-digit",
      minute: "2-digit",
    });
  if (depth !== "—") expect(feed.lines.join("\n")).toContain(clock(happo.asOf));
  expect(feed.lines).toContain("jp-ski-map.vercel.app");

  // and the page behind it, whose estimate (if it has one) is not on the card
  if (depth !== "—")
    await expect(card.locator("[data-snow-depth]")).toContainText(depth);
  const fresh = card.locator("[data-snow-new]");
  if (isReported) await expect(fresh).toContainText(newSnow);
  else await expect(fresh).not.toHaveAttribute("data-snow-new", "reported");

  await dialog.getByRole("button", { name: "Story 9:16" }).click();
  await expect(dialog.locator("[data-share-picture='story']")).toBeVisible();
  const story = await saved(page, save(page));
  expect(story.size).toEqual([1080, 1920]);
  expect(story.lines).toEqual(feed.lines);

  // Escape closes the dialog alone, and the button has the focus back
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(card).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Share snow card" }),
  ).toBeFocused();
});

test("the whole valley's card, from the table", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    storageState: tableSeen(new URL(baseURL ?? "").origin, "full"),
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  // the table's look, not its mountains: drawn on the CPU they hold the page for 20 s
  await page.route(/tiles\.openfreemap\.org|\/map\/.*pmtiles/, (r) =>
    r.abort(),
  );
  await page.goto("/");
  const button = page.locator("[data-share-card='valley']");
  const [response] = await Promise.all([answered(page), button.click()]);
  const snow = (await response.json()) as ResortSnow[];
  const resorts = await (
    await page.request.get(`${baseURL}/api/resorts`)
  ).json();
  await expect(page.locator("[data-share-picture='feed']")).toBeVisible({
    timeout: 15_000,
  });
  const { lines, name } = await saved(page, save(page));
  expect(name).toBe("hakuba-valley-feed.png");
  const facts = cardFacts("valley", resorts, snow, new Date());
  expect(after(lines, "Most new snow today")).toBe(facts?.newSnow.value);
  expect(after(lines, "Deepest snow")).toBe(facts?.depth.value);
  expect(after(lines, "Lifts open")).toBe(facts?.lifts.value);
  await context.close();
});

test("a card that can't be drawn says so and can be asked for again", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/card/happo-one?*", (route) =>
    fail ? route.fulfill({ status: 502 }) : route.fallback(),
  );
  await page.goto("/?area=happo-one");
  await page.locator("[data-share-card='happo-one']").click();
  const dialog = page.getByRole("dialog", { name: "Share snow card" });
  await expect(dialog.getByRole("alert")).toContainText("couldn't be drawn");
  fail = false;
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.locator("[data-share-picture]")).toBeVisible();
});

test("unknown resorts and shapes are refused", async ({ request }) => {
  expect((await request.get("/card/niseko")).status()).toBe(404);
  expect((await request.get("/card/goryu?format=poster")).status()).toBe(400);
});

test("320 px: the share button covers nothing on a resort's card", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?area=kashimayari");
  const card = page.locator("[data-map-card]");
  const share = card.locator("[data-share-card]");
  await expect(share).toBeVisible();
  const box = await share.boundingBox();
  if (!box) throw new Error("no share button");
  for (const other of [
    card.getByRole("button", { name: "Close" }),
    card.locator("h2").first(),
    card.locator("[data-snow-new]"),
  ]) {
    const b = await other.boundingBox();
    if (!b) continue;
    const apart =
      b.x >= box.x + box.width ||
      b.x + b.width <= box.x ||
      b.y >= box.y + box.height ||
      b.y + b.height <= box.y;
    expect(apart, await other.innerText()).toBe(true);
  }
});

test("a link preview's picture says what the API reports", async ({
  request,
}) => {
  const card = await request.get("/card/happo-one?format=og");
  expect(card.headers()["content-type"]).toBe("image/png");
  const png = await card.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);

  const [resorts, snow] = (await Promise.all(
    ["/api/resorts", "/api/snow/resorts"].map(async (path) =>
      (await request.get(path)).json(),
    ),
  )) as [Resort[], ResortSnow[]];
  const facts = cardFacts("happo-one", resorts, snow, new Date());
  const lines = readText(png)?.split("\n") ?? [];
  for (const fact of [facts?.newSnow, facts?.depth, facts?.lifts]) {
    const at = lines.indexOf(fact?.label ?? "");
    expect(lines[at + 1]).toBe(fact?.value);
    expect(lines).toContain(fact?.source);
  }
});

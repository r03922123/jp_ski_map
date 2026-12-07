import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { expect, test } from "@playwright/test";

const DEMO_DIR = ".ux-evidence/demo";
const MARCH_20 = readFileSync(
  "e2e/fixtures/bus-options-2026-03-20.json",
  "utf8",
);
const HOTEL_HAKUBA_BUS = "/?from=36.69711,137.85393&mode=bus";

test("agent records a product walkthrough video of Hakuba shuttle planning", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    !process.env.E2E_DEMO,
    "Set E2E_DEMO=1 to record the product walkthrough video.",
  );

  mkdirSync(DEMO_DIR, { recursive: true });
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: DEMO_DIR, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();
  const runtimeErrors: string[] = [];
  page.on("pageerror", (err) => runtimeErrors.push(err.message.slice(0, 140)));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      /Maximum update depth|Warning:|Uncaught/.test(msg.text())
    ) {
      runtimeErrors.push(msg.text().slice(0, 140));
    }
  });

  await page.route("**/api/bus/options**", (route) =>
    route.fulfill({ contentType: "application/json", body: MARCH_20 }),
  );

  // Scene 1: Open Hakuba Ski Map with a shareable hotel start coordinate
  await page.goto(HOTEL_HAKUBA_BUS);
  await page.getByLabel("Leave after").fill("2026-12-26T08:00");
  await page.waitForTimeout(800);

  // Scene 2: Select Hakuba47 shuttle option to showcase live shuttle options & caveat
  const hakuba47 = page.getByRole("region", {
    name: "Hakuba47 Mountain Resort",
  });
  await expect(hakuba47.getByText("08:11 → 08:39")).toBeVisible({
    timeout: 15_000,
  });
  await hakuba47.getByRole("button").first().click();
  await page.waitForTimeout(1000);

  // Scene 3: Toggle "Free shuttles only" filter and verify timetable caveat + shareable URL
  await page.getByLabel("Free shuttles only").check();
  await page.waitForTimeout(800);
  await page.getByLabel("Free shuttles only").uncheck();
  await page.waitForTimeout(800);
  await expect(page.getByText(/may change without notice/i)).toBeVisible();
  const params = new URL(page.url()).searchParams;
  expect(params.get("from")).toBe("36.69711,137.85393");
  expect(params.get("mode")).toBe("bus");
  expect(params.get("resort")).toBe("hakuba47");
  expect(runtimeErrors).toEqual([]);

  const video = page.video();
  await context.close();

  const videoPath = await video?.path();
  expect(videoPath).toBeTruthy();
  if (videoPath) {
    expect(existsSync(videoPath)).toBe(true);
    expect(statSync(videoPath).size).toBeGreaterThan(10_000);
  }
});

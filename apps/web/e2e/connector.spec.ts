import { expect, test } from "@playwright/test";

test("visitors can copy the public endpoint without sharing their trip", async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/?from=36.69711,137.85393&mode=walk");
  const endpoint = new URL(
    "/mcp",
    process.env.E2E_PROD ? page.url() : "http://127.0.0.1:8011",
  ).href;
  await page.getByRole("button", { name: "Explore Hakuba" }).click();
  await page
    .getByRole("link", { name: "Connect an AI assistant" })
    .click({ timeout: 5000 });
  await expect(page.getByLabel("Server URL")).toHaveValue(endpoint);
  await page.getByRole("button", { name: "Copy URL" }).click();
  await expect(page.getByText("Copied", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    endpoint,
  );
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.screenshot({ path: info.outputPath("connect.png") });
});

test("the connector explains support and location privacy", async ({
  page,
}) => {
  await page.goto("/connect");
  await expect(
    page.getByRole("link", { name: "Email support" }),
  ).toHaveAttribute("href", /^mailto:/);
  await page.getByRole("link", { name: "Privacy policy" }).click();
  await expect(
    page.getByRole("heading", { name: "Connector privacy policy" }),
  ).toBeVisible();
  await expect(page.getByText(/Photon/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Email support" }),
  ).toHaveAttribute("href", /^mailto:/);
});

test("Claude card opens a local tour and keeps trip details off the directory link", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".mp4")) requests.push(r.url());
  });
  await page.goto("/?from=36.69711,137.85393&mode=walk");
  await page.getByRole("button", { name: "Explore Hakuba" }).click();
  const link = page.getByRole("link", { name: "Open in Claude" });
  await expect(link).toBeInViewport();
  await expect(link).toHaveAttribute(
    "href",
    "https://claude.ai/directory/hakuba-ski-map",
  );
  await expect(link).toHaveAttribute("rel", /noreferrer/);
  expect(requests).toHaveLength(0);
  await page.screenshot({ path: info.outputPath("claude-card.png") });
  const toggle = page.getByRole("button", { name: /Watch tour/ });
  await toggle.click();
  const video = page.locator("video");
  await expect(video).toBeVisible();
  await expect
    .poll(() =>
      video.evaluate((v) =>
        v instanceof HTMLVideoElement ? v.currentTime : 0,
      ),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Close tour" }).click();
  await expect(video).toHaveCount(0);
  await page.goto("/connect");
  await expect(link).toBeVisible();
  await expect(page.getByLabel("Server URL")).toBeVisible();
});

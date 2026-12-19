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

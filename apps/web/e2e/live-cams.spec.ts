import { expect, test } from "@playwright/test";
import {
  card,
  expectFailed,
  expectLive,
  openGoryu,
  streams,
} from "./live-cams";

test.setTimeout(90_000);

test("a camera that streams plays, and only then says live", async ({
  page,
}) => {
  await streams(page, "live");
  await openGoryu(page);
  await expectLive(page);
  // a camera page is a link: nothing on the card claims to be live
  await card(page).getByRole("tab", { name: "Alps Daira 360°" }).click();
  await expect(card(page).locator("iframe")).toHaveCount(0);
  await expect(card(page).getByText("Live now")).toHaveCount(0);
  await expect(
    card(page).getByRole("link", { name: "Open Alps Daira 360°" }),
  ).toHaveAttribute("href", "https://goryu.panomax.com/");
});

test("a stream that has ended says so, and Try again recovers", async ({
  page,
}) => {
  await streams(page, "ended");
  await openGoryu(page);
  await expectFailed(page);
  await streams(page, "live");
  await card(page).getByRole("button", { name: "Try again" }).click();
  await expectLive(page);
});

test("a finished stream's recording is not shown as live", async ({ page }) => {
  await streams(page, "recording");
  await openGoryu(page);
  await expectFailed(page);
});

for (const kind of ["silent", "blocked"] as const)
  test(`a player that is ${kind} fails instead of waiting for ever`, async ({
    page,
  }) => {
    await streams(page, kind);
    await openGoryu(page);
    await expect(
      card(page).getByText("Connecting to the camera…"),
    ).toBeVisible();
    await expectFailed(page, 25_000);
  });

test("the cameras directory loads only the selected stream", async ({
  page,
}) => {
  await streams(page, "live");
  await page.goto("/cameras");
  await expect(page.locator("[data-camera-resort]")).toHaveCount(10);
  await expect(page.locator("iframe")).toHaveCount(0);
  const feeds = page.locator("[data-camera-resort=goryu] button");
  await feeds.first().click();
  await expect(page.getByText("Live now")).toBeVisible();
  await feeds.nth(1).click();
  await expect(page.locator("iframe")).toHaveCount(1);
  await expect(feeds.first()).toHaveAttribute("aria-expanded", "false");
  await feeds.nth(1).click();
  await expect(page.locator("iframe")).toHaveCount(0);
});

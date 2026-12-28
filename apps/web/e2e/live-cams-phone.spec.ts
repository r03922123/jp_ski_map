import { devices, expect, test } from "@playwright/test";
import {
  card,
  expectFailed,
  expectLive,
  openGoryu,
  streams,
} from "./live-cams";

// The same flows as live-cams.spec.ts on an emulated iPhone, reported apart (SPEC-e2e-ci).
const { defaultBrowserType: _, ...IPHONE } = devices["iPhone 14"];
test.use({ ...IPHONE, viewport: { width: 390, height: 844 } });
test.setTimeout(120_000);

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

for (const kind of ["recording", "recording unplayed"] as const)
  test(`a ${kind} is not shown as a camera`, async ({ page }) => {
    await streams(page, kind);
    await openGoryu(page);
    await expectFailed(page);
  });

test("a stream waiting for its play button is called a still", async ({
  page,
}) => {
  await streams(page, "autoplay blocked");
  await openGoryu(page);
  await expect(
    card(page).getByText("Still picture, not live. Press play."),
  ).toBeVisible();
  await expect(card(page).getByText("Live now")).toHaveCount(0);
  await expect(card(page).locator("iframe")).toBeVisible();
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

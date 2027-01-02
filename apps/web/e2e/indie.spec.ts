import { expect, test } from "@playwright/test";
import { fixDay } from "./fixed-day";
import { at, labels } from "./parchment";

test("night atlas keeps the timetable and isolates its relief palette", async ({
  page,
}) => {
  await fixDay(page);
  await page.goto("/indie");
  await at(page, "valley");
  const ground = page.locator("[data-ink-ground]").first();
  await expect(ground).toHaveCSS("stroke", "rgb(200, 209, 203)");
  await expect(page.locator("[data-parchment-line]").first()).toHaveCSS(
    "stroke",
    "rgb(102, 250, 255)",
  );
  await expect(page.locator("[data-bus-key]")).toBeVisible();
  await labels(page).first().click();
  await expect(page.locator(".pm-card").first()).toBeVisible();
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  await expect(ground).toHaveCSS("stroke", "rgb(74, 52, 33)");
});

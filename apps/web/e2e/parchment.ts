import { expect, type Page } from "@playwright/test";

// Shared by parchment.spec.ts (desktop) and parchment-phone.spec.ts.
export const labels = (page: Page) => page.locator("[data-parchment-resort]");
export const state = (page: Page, is: string) =>
  expect(page.locator("[data-parchment]")).toHaveAttribute(
    "data-parchment",
    is,
  );

export const sheet = (page: Page) => page.locator(".pm-sheet");
/** The map rests at a level and its ink is drawn for it. */
export const at = async (page: Page, level: string) => {
  await expect(sheet(page)).toHaveAttribute("data-level", level);
  await expect(sheet(page)).toHaveAttribute("data-settled", "true");
};
export const scale = async (page: Page) =>
  Number(await sheet(page).getAttribute("data-scale"));

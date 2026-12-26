import { expect, type Page, test } from "@playwright/test";
import { tableSeen } from "./table-state";

/** The search box shows what was typed (physical test, 2026-12-26: "…r Happo"). */
const box = (page: Page) =>
  page.getByRole("combobox", { name: "Search hotel or place" });
const scrolled = (page: Page) =>
  box(page).evaluate((e: HTMLInputElement) => ({
    hidden: e.scrollWidth - e.clientWidth,
    from: Math.round(e.scrollLeft),
  }));

test.use({
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "flat")),
});

for (const [name, viewport] of Object.entries({
  phone: { width: 390, height: 844 },
  desktop: { width: 1280, height: 900 },
}))
  test(`${name}: the whole query shows while typing, a longer one from its start after`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/places/suggest?*", (r) => r.fulfill({ json: [] }));
    await page.goto("/");
    await box(page).click();
    await box(page).pressSequentially("coffee near Happo");
    expect((await scrolled(page)).hidden).toBeLessThanOrEqual(0);

    await box(page).pressSequentially(" gondola base station and terminal");
    expect((await scrolled(page)).from).toBeGreaterThan(0);
    await page.keyboard.press("Tab");
    await expect(box(page)).not.toBeFocused();
    expect((await scrolled(page)).from).toBe(0);
    // and Plan route has its words back, which a click on the icon reaches
    await box(page).click();
    await page.getByRole("button", { name: "Plan route" }).click();
    await expect(page.getByRole("combobox", { name: /^To/ })).toBeVisible();
  });

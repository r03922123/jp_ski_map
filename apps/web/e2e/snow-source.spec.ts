import { expect, type Page, test } from "@playwright/test";
import { open } from "./fixed-day";

/**
 * One resort, one report (SPEC-snow-conditions): its label, its row and its page give the same
 * number at the same time, and a model's figure never looks like a resort's.
 */
const row = (page: Page, id: string) => page.locator(`[data-snow-row='${id}']`);

for (const [name, viewport] of Object.entries({
  phone: { width: 390, height: 844 },
  desktop: { width: 1280, height: 900 },
})) {
  test.describe(name, () => {
    test.use({ viewport });

    test("a resort's time is the same on its label, its row and its page", async ({
      page,
    }) => {
      await open(page);
      for (const id of ["happo-one", "goryu", "cortina"]) {
        const label = page.locator(`[data-resort-marker='${id}']`);
        const at = await label.getAttribute("data-as-of");
        await expect(row(page, id).locator("time")).toHaveAttribute(
          "datetime",
          at ?? "none",
        );
        // not innerText, which is empty while the panel is folded away
        const shown =
          (await row(page, id).locator("time").textContent()) ?? "none";
        await label.dispatchEvent("click");
        const card = page.locator("[data-resort-snow]");
        await expect(card).toHaveAttribute("data-resort-snow", id);
        for (const stat of ["[data-snow-depth]", "[data-snow-new]"])
          await expect(card.locator(`${stat} time`)).toHaveText(shown);
        await page.getByRole("button", { name: "Close", exact: true }).click();
        await expect(card).toHaveCount(0);
      }
    });

    test("the ranked list gives the whole time too", async ({ page }) => {
      await open(page, "/?from=36.69736,137.85393&mode=walk");
      const times = page.locator("[data-ranked-resort] time");
      await expect(times.first()).toBeAttached();
      for (const time of await times.all())
        expect(
          await time.evaluate((e) => {
            const line = e.parentElement as HTMLElement;
            return line.scrollWidth - line.clientWidth;
          }),
        ).toBeLessThanOrEqual(0);
    });

    test("the list tells reported new snow from the model's, in a column that fits", async ({
      page,
    }) => {
      await open(page);
      const cell = (id: string) => row(page, id).locator("[data-new-snow]");
      await expect(cell("happo-one")).toHaveAttribute(
        "data-new-snow",
        "reported",
      );
      await expect(cell("sanosaka")).toHaveAttribute("data-new-snow", "model");
      await expect(cell("sanosaka")).toHaveText(/est\.$/);
      const weight = (id: string) =>
        cell(id).evaluate((e) =>
          Number(
            getComputedStyle(
              e.firstElementChild?.matches(".sr-only")
                ? e
                : (e.firstElementChild ?? e),
            ).fontWeight,
          ),
        );
      expect(await weight("happo-one")).toBeGreaterThan(
        await weight("sanosaka"),
      );
      for (const r of await page.locator("[data-snow-row] button").all())
        expect(
          await r.evaluate((e) => e.scrollWidth - e.clientWidth),
        ).toBeLessThanOrEqual(0);
    });
  });
}

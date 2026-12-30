import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * Journey: THE ROUTE PANEL, entered by Plan route (SPEC-web-app v1.42, audit #312 U1 and U6).
 * The other journeys open a trip from its link, which never sets Plan route's two boxes.
 * Needs the API and Valhalla running.
 */

test.describe.configure({ retries: 1, timeout: 60_000 });

const DEVICES = [
  {
    name: "phone 390x844",
    use: {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    },
  },
  { name: "laptop 1440x900", use: { viewport: { width: 1440, height: 900 } } },
];
const HOTEL = {
  en: "Courtyard by Marriott Hakuba",
  ja: "コートヤード･バイ･マリオット 白馬",
};
const RESORT = {
  en: "White Resort HAKUBA SANOSAKA",
  ja: "ホワイトリゾート白馬さのさか",
};

const boxes = (page: Page) =>
  page.locator("[data-trip-header]").getByRole("combobox");
const answer = (page: Page) => page.locator("[data-sheet-answer]");

async function pick(page: Page, box: Locator, name: string) {
  await box.fill(name);
  await page.getByRole("option", { name }).first().click();
}

/** Plan route, then both ends typed. */
async function plan(page: Page, locale: "en" | "ja" = "en") {
  await page.addInitScript((l) => {
    if (!localStorage.getItem("hakuba:locale"))
      localStorage.setItem("hakuba:locale", l);
  }, locale);
  await page.goto("/");
  await page
    .getByRole("button", { name: locale === "ja" ? "経路検索" : "Plan route" })
    .click();
  await expect(boxes(page)).toHaveCount(2);
  await pick(page, boxes(page).nth(0), HOTEL[locale]);
  await pick(page, boxes(page).nth(1), RESORT[locale]);
  await expect(answer(page)).toBeVisible({ timeout: 20_000 });
  // a desktop pick keeps the focus, and a focused box is an ordinary input
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
}

/** The text is on screen, all of it: neither its width nor its lines are cut. */
async function expectWhole(shown: Locator, text: string) {
  await expect(shown).toBeVisible();
  await expect(shown).toHaveText(text);
  const cut = await shown.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const words = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return Math.max(words.right - box.right, words.bottom - box.bottom);
  });
  expect(cut).toBeLessThanOrEqual(1);
}

for (const device of DEVICES) {
  test.describe(device.name, () => {
    test.use(device.use);

    for (const locale of ["en", "ja"] as const) {
      test(`both ends show their whole name (${locale})`, async ({ page }) => {
        await plan(page, locale);

        await expect(boxes(page).nth(0)).toHaveValue(HOTEL[locale]);
        await expect(boxes(page).nth(1)).toHaveValue(RESORT[locale]);
        const shown = page.locator("[data-box-text] > span");
        await expectWhole(shown.nth(0), HOTEL[locale]);
        await expectWhole(shown.nth(1), RESORT[locale]);
        // inside the box, beside its ✕
        const box = await boxes(page).nth(1).boundingBox();
        const text = await shown.nth(1).boundingBox();
        if (!box || !text) throw new Error("the To box is not laid out");
        expect(text.y).toBeGreaterThanOrEqual(box.y);
        expect(text.y + text.height).toBeLessThanOrEqual(box.y + box.height);
      });
    }

    test("focused From and To boxes wrap without clipping while editing", async ({
      page,
    }) => {
      await plan(page);
      for (const index of [0, 1]) {
        const field = boxes(page).nth(index);
        const overlay = page.locator("[data-box-text]").nth(index);
        const before = await field.boundingBox();
        await expect(overlay).toBeVisible();

        await field.focus();

        await expect(overlay).toBeHidden();
        await expect(field).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
        const clip = await field.evaluate((el) => ({
          x: el.scrollWidth - el.clientWidth,
          y: el.scrollHeight - el.clientHeight,
        }));
        expect(clip.x).toBeLessThanOrEqual(1);
        expect(clip.y).toBeLessThanOrEqual(1);

        await field.blur();
        await expect(overlay).toBeVisible();
        const after = await field.boundingBox();
        if (before && after) {
          expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
        }
      }
    });

    test("a link's trip is named in the page's language", async ({ page }) => {
      await page.addInitScript(() =>
        localStorage.setItem("hakuba:locale", "ja"),
      );
      await page.goto("/?from=36.69877,137.86197&mode=walk&resort=sanosaka");
      await expect(boxes(page).nth(1)).toHaveValue(RESORT.ja, {
        timeout: 15_000,
      });
    });

    test("the resort list cuts no name or walk time", async ({ page }) => {
      await plan(page);
      const rows = page.locator("[data-ranked-resort]");
      await expect(rows).toHaveCount(10, { timeout: 20_000 });
      await expect(rows.first()).toContainText("min walk");

      const cut = await rows
        .locator("button[aria-pressed] > span:first-child > span:last-child")
        .evaluateAll((cells) =>
          cells.flatMap((c) =>
            [...c.children]
              .slice(0, 2) // the name and what is under it
              .filter(
                (el) =>
                  el.scrollWidth > el.clientWidth + 1 ||
                  el.scrollHeight > el.clientHeight + 1,
              )
              .map((el) => el.textContent),
          ),
        );
      expect(cut).toEqual([]);
    });

    test("Remove destination goes back to one box and the place card", async ({
      page,
    }) => {
      await plan(page);

      await page.getByRole("button", { name: "Remove destination" }).click();

      await expect(boxes(page)).toHaveCount(1);
      await expect(boxes(page)).toHaveValue(HOTEL.en);
      await expect(
        page
          .getByRole("group", { name: "From here" })
          .getByRole("button", { name: "Directions" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Pick start on map" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Pick destination on map" }),
      ).toHaveCount(0);
      await expect(page).toHaveURL(/from=/);
      await expect(page).not.toHaveURL(/resort=|dest=/);
      // its two Back steps went with it
      await expect
        .poll(() => page.evaluate(() => history.state?.overlay === true))
        .toBe(false);
      // and Plan route opens the two boxes again, with the start still there
      await page.getByRole("button", { name: "Plan route" }).click();
      await expect(boxes(page)).toHaveCount(2);
      await expect(boxes(page).nth(0)).toHaveValue(HOTEL.en);
    });

    test("Remove destination with no start keeps the two boxes", async ({
      page,
    }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "Plan route" }).click();
      await pick(page, boxes(page).nth(1), RESORT.en);
      await expect(page).toHaveURL(/resort=sanosaka/);

      await page.getByRole("button", { name: "Remove destination" }).click();

      await expect(page).not.toHaveURL(/resort=/);
      await expect(boxes(page)).toHaveCount(2);
    });
  });
}

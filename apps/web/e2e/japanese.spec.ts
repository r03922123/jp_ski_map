import { expect, type Page, test } from "@playwright/test";

/**
 * Japanese has no English left over in what the components and MapLibre write themselves
 * (SPEC-web-app v1.42), and the changelog has its page and its link. On a laptop and on a phone:
 * the layers panel and the credits are laid out differently there.
 */

test.setTimeout(90_000);

async function openIn(page: Page, language: "en" | "ja", url = "/") {
  await page.addInitScript((l) => {
    // once: a reload keeps what the test chose since
    if (!localStorage.getItem("hakuba:locale"))
      localStorage.setItem("hakuba:locale", l);
  }, language);
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
}

const CREDITS = ".maplibregl-ctrl-attrib";
const JAPANESE = {
  ".maplibregl-canvas": "地図",
  ".maplibregl-ctrl-zoom-in": "拡大",
  ".maplibregl-ctrl-zoom-out": "縮小",
  ".maplibregl-ctrl-compass": "ドラッグで地図を回転、クリックで北を上に戻す",
  ".maplibregl-ctrl-attrib-button": "地図の出典を表示・非表示",
};
const ENGLISH = {
  ".maplibregl-canvas": "Map",
  ".maplibregl-ctrl-zoom-in": "Zoom in",
  ".maplibregl-ctrl-zoom-out": "Zoom out",
  ".maplibregl-ctrl-compass": "Drag to rotate map, click to reset north",
  ".maplibregl-ctrl-attrib-button": "Toggle attribution",
};

async function expectNames(page: Page, names: Record<string, string>) {
  for (const [selector, name] of Object.entries(names))
    await expect(page.locator(selector)).toHaveAttribute("aria-label", name);
}

const creditWords = (page: Page) => page.locator(CREDITS).textContent();

/** What on the panel's foot is broken over two lines, cut off, or under something else. */
const footFaults = (page: Page) =>
  page.locator("[data-layers-panel]").evaluate((panel) => {
    const edge = panel.getBoundingClientRect();
    const els = [
      ...(panel.lastElementChild?.querySelectorAll("a, button") ?? []),
    ].filter((el) => el.getBoundingClientRect().width > 0);
    const faults: string[] = [];
    if (edge.left < 0 || edge.right > innerWidth)
      faults.push(`the panel is ${edge.width} px wide`);
    for (const [i, el] of els.entries()) {
      const a = el.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(el);
      if (text.getClientRects().length !== 1)
        faults.push(`${el.textContent}: two lines`);
      if (
        a.left < edge.left ||
        a.right > Math.min(edge.right, innerWidth) ||
        a.bottom > edge.bottom
      )
        faults.push(`${el.textContent}: cut off`);
      for (const other of els.slice(i + 1)) {
        const b = other.getBoundingClientRect();
        if (
          a.left < b.right &&
          b.left < a.right &&
          a.top < b.bottom &&
          b.top < a.bottom
        )
          faults.push(`${el.textContent}: over ${other.textContent}`);
      }
    }
    return faults;
  });

for (const [width, height] of [
  [320, 568],
  [320, 667],
  [740, 360],
  [844, 390],
  [1024, 700],
])
  for (const language of ["en", "ja"] as const)
    test(`the panel's foot is whole at ${width}x${height}, ${language}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openIn(page, language);
      await page
        .getByRole("button", { name: /^(Map layers|地図レイヤー)$/ })
        .click();
      expect(await footFaults(page)).toEqual([]);
    });

// the system's font is wider on some phones, and on CI, than on others
test("the panel's foot is whole at 320 px in a wide font", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 667 });
  await openIn(page, "en");
  await page.addStyleTag({
    content: "[data-layers-panel] * { letter-spacing: 0.05em !important }",
  });
  await page.getByRole("button", { name: "Map layers" }).click();
  expect(await footFaults(page)).toEqual([]);
});

for (const [name, viewport, touch] of [
  ["laptop 1280x800", { width: 1280, height: 800 }, false],
  ["phone 390x844", { width: 390, height: 844 }, true],
] as const) {
  test.describe(name, () => {
    test.use({ viewport, isMobile: touch, hasTouch: touch });

    test("the map's names and credits are Japanese", async ({ page }) => {
      await openIn(page, "ja");
      await expectNames(page, JAPANESE);
      const credits = await creditWords(page);
      for (const word of ["コース:", "雪:", "シャトル:", "場所:", "地形:"])
        expect(credits).toContain(word);
      expect(credits).not.toMatch(
        /(Runs|Snow|Shuttle|Places|Terrain):|licences/,
      );
      // Copernicus' own sentence stays as its licence has it
      expect(credits).toContain(
        "produced using Copernicus WorldDEM-30 © DLR e.V.",
      );
    });

    test("a change of language reaches the map without a new one", async ({
      page,
    }) => {
      await openIn(page, "en");
      await expectNames(page, ENGLISH);
      expect(await creditWords(page)).toContain("Runs:");
      const canvas = await page.locator(".maplibregl-canvas").elementHandle();
      const toggle = page.locator("[data-lang-toggle]:visible");
      await toggle.getByRole("button", { name: "日本語" }).click();
      await expectNames(page, JAPANESE);
      await expect(page.locator(CREDITS)).toContainText("コース:");
      await expect(page.locator(CREDITS)).not.toContainText("Runs:");
      await toggle.getByRole("button", { name: "EN" }).click();
      await expectNames(page, ENGLISH);
      await expect(page.locator(CREDITS)).toContainText("Runs:");
      expect(await canvas?.evaluate((el) => el.isConnected)).toBe(true);
    });

    test("the layers panel is Japanese and its foot leads to the changelog", async ({
      page,
    }) => {
      await openIn(page, "ja");
      await page.getByRole("button", { name: "地図レイヤー" }).click();
      const panel = page.locator("[data-layers-panel]");
      for (const look of ["アルペン", "起伏", "スポーツ"])
        await expect(
          panel.getByRole("button", { name: look, exact: true }),
        ).toBeInViewport({ ratio: 1 });
      await expect(panel).not.toContainText(/Alpine|Relief|Sport/);
      expect(await footFaults(page)).toEqual([]);
      await expect(
        panel.getByRole("link", { name: "羊皮紙の地図" }),
      ).toBeInViewport({ ratio: 1 });
      await panel.getByRole("link", { name: "更新履歴" }).click();
      await expect(page).toHaveURL(/\/changelog$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "更新履歴",
      );
    });

    test("the changelog reads in both languages and fits", async ({ page }) => {
      const response = await page.goto("/changelog");
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Changelog",
      );
      const release = page.locator("[data-release='2026-12-23']");
      await expect(release).toContainText("23 December 2026");
      await expect(release).toContainText("The 3D table comes first");
      await page.getByRole("button", { name: "日本語" }).click();
      await expect(release).toContainText("2026年12月23日");
      await expect(release).toContainText("立体模型を最初の画面に");
      await expect(release).not.toContainText("Changed");
      expect(
        await page
          .locator("main")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBe(0);
    });

    test("a trip's marks on the map are named in Japanese", async ({
      page,
    }) => {
      await openIn(
        page,
        "ja",
        "/?from=36.69711,137.85393&mode=walk&resort=happo-one",
      );
      await expect(page.locator("img[alt='目的地']")).toBeAttached({
        timeout: 30_000,
      });
      await expect(page.locator("[data-route-label='active']")).toHaveAttribute(
        "aria-label",
        /^選択中の経路、/,
        { timeout: 30_000 },
      );
    });

    test("a meeting's line is Japanese", async ({ page }) => {
      await openIn(page, "ja", "/?meet=rhythm&at=2030-02-13T10:00");
      await page.getByRole("button", { name: "自分の経路を検索" }).click();
      await expect(
        page.getByText(
          "待ち合わせ 2030-02-13 · 10:00（日本時間）· Rhythm Happo",
        ),
      ).toBeVisible();
    });
  });
}

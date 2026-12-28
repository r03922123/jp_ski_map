import { devices, expect, test } from "@playwright/test";
import type { Brief, Resort, WeatherSnapshot } from "@/lib/api";
import { briefFacts, closedResorts, openPick } from "@/lib/share/facts";
import { readText } from "@/lib/share/png-text";

// SPEC-share-cards: the brief against the live API's own answer.
test("the brief ranks what the resorts reported, and its story card agrees", async ({
  page,
  request,
}) => {
  await page.goto("/today");
  await expect(page.locator("[data-brief-resort]")).toHaveCount(10);
  const brief = (await (await request.get("/api/brief")).json()) as Brief;
  const resorts = (await (
    await request.get("/api/resorts")
  ).json()) as Resort[];
  const weather = (await (
    await request.get("/api/weather")
  ).json()) as WeatherSnapshot;
  const closed = closedResorts(weather);

  const order = await page
    .locator("[data-brief-resort]")
    .evaluateAll((rows) =>
      rows.map((r) => r.getAttribute("data-brief-resort")),
    );
  expect(order).toEqual(brief.resorts.map((s) => s.resortId));
  for (const s of brief.resorts)
    await expect(
      page.locator(
        `[data-brief-resort='${s.resortId}'] [data-brief='newSnow']`,
      ),
    ).toHaveText(s.newSnowCm === null ? "—" : `${s.newSnowCm}cm`);
  await expect(page.locator("[data-powder-pick]")).toHaveAttribute(
    "data-powder-pick",
    openPick(brief, closed).pick ?? "",
  );
  await expect(page.locator("[data-brief-resort] [data-closed]")).toHaveCount(
    closed.size,
  );

  await page.locator("[data-share-card='today']").click();
  const dialog = page.getByRole("dialog", { name: "Share snow card" });
  await dialog.getByRole("button", { name: "Story 9:16" }).click();
  await expect(dialog.locator("[data-share-picture='story']")).toBeVisible();
  const png = await (await request.get("/card/today?format=story")).body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);
  const facts = briefFacts(brief, resorts, weather, new Date());
  expect(readText(png)?.split("\n")).toEqual(
    expect.arrayContaining([
      facts.title,
      facts.newSnow.value,
      facts.newSnow.source,
    ]),
  );
});

test.describe("on an emulated iPhone", () => {
  const { defaultBrowserType: _, ...IPHONE } = devices["iPhone 14"];
  test.use({ ...IPHONE, viewport: { width: 390, height: 844 } });

  test("the pick and its Share are on the first screen, and nothing runs off the side", async ({
    page,
  }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/today");
      await expect(page.locator("[data-powder-pick] h2")).toBeInViewport({
        ratio: 1,
      });
      const share = page.locator("[data-share-card='today']");
      await expect(share).toBeInViewport({ ratio: 1 });
      const box = await share.boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThan(43);
      const over = await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(over).toBe(0);
      if (width === 390)
        await page.screenshot({ path: test.info().outputPath("today.png") });
    }
    await page.locator("[data-share-card='today']").tap();
    await expect(
      page.getByRole("dialog").locator("[data-share-picture='feed']"),
    ).toBeInViewport({ ratio: 1, timeout: 20_000 });
    await page.goBack();
    await expect(page.getByRole("dialog")).toBeHidden();
    // the last way out clears the bottom edge
    const map = page.getByRole("link", { name: "Open the map" });
    await map.scrollIntoViewIfNeeded();
    await expect(map).toBeInViewport({ ratio: 1 });
  });

  test("Share covers none of the words on the picture, in either language", async ({
    page,
  }) => {
    for (const locale of ["en", "ja"]) {
      await page.addInitScript(
        (l) => localStorage.setItem("hakuba:locale", l),
        locale,
      );
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto("/today");
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        // a page still streaming in holds a second, hidden copy
        const title = await page
          .locator("[data-powder-pick] h2")
          .filter({ visible: true })
          .boundingBox();
        const share = await page
          .locator("[data-share-card='today']")
          .filter({ visible: true })
          .boundingBox();
        expect(
          (title?.x ?? Number.NaN) + (title?.width ?? 0),
          `${locale} at ${width}px`,
        ).toBeLessThanOrEqual(share?.x ?? 0);
      }
    }
  });
});

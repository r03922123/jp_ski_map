import { expect, test } from "@playwright/test";

// The live timetables and the real search, on a day of the season (SPEC-web-app v1.41).
// Hakuba Cortina to Jigatake: no direct shuttle runs, and nothing said that a change gets there.
const CORTINA_TO_JIGATAKE =
  "/?from=36.77721,137.88832&mode=bus&resort=jigatake";

for (const [lang, words] of Object.entries({
  en: {
    list: "With a change of bus",
    change: "Change at Hakuba Happo Bus Terminal: 30 min",
    none: /No more shuttles/,
  },
  ja: {
    list: "乗り換えあり",
    change: "Hakuba Happo Bus Terminalで乗り換え: 30分",
    none: /このスキー場へのシャトルはありません/,
  },
})) {
  test(`a resort with no direct bus shows the trip that changes (${lang})`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date("2027-01-12T07:00:00+09:00"));
    await page.goto(CORTINA_TO_JIGATAKE);
    await page.getByLabel("Leave after").fill("2027-01-12T08:00");
    if (lang === "ja") {
      await page.getByRole("button", { name: "Map layers" }).click();
      await page
        .getByRole("button", { name: "日本語" })
        .filter({ visible: true })
        .click();
      await page.keyboard.press("Escape");
    }

    const trips = page.getByRole("region", { name: words.list });
    await expect(trips).toBeVisible({ timeout: 20_000 });
    await expect(trips).toContainText("V2›V1");
    await expect(trips).toContainText("10:10 → 12:28");
    const leave = trips.locator("[data-leave-by]");
    await expect(leave).toContainText(
      lang === "ja" ? "出発の目安" : "Leave by",
    );
    await expect(leave.locator("time")).toHaveCSS("font-size", "36px");
    await expect(trips).toContainText(words.change);
    await expect(page.getByText(words.none)).toHaveCount(0);
  });
}

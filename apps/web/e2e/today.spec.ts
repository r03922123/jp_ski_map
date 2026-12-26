import { expect, test } from "@playwright/test";
import type { Brief, Resort } from "@/lib/api";
import { briefFacts } from "@/lib/share/facts";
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
    brief.pick ?? "",
  );

  await page.locator("[data-share-card='today']").click();
  const dialog = page.getByRole("dialog", { name: "Share snow card" });
  await dialog.getByRole("button", { name: "Story 9:16" }).click();
  await expect(dialog.locator("[data-share-picture='story']")).toBeVisible();
  const png = await (await request.get("/card/today?format=story")).body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);
  const facts = briefFacts(brief, resorts);
  expect(readText(png)?.split("\n")).toEqual(
    expect.arrayContaining([
      facts.title,
      facts.newSnow.value,
      facts.newSnow.source,
    ]),
  );
});

test("a link to the brief unfurls to its pick", async ({ request }) => {
  const html = await (
    await request.get("/today", {
      headers: { "User-Agent": "facebookexternalhit/1.1;line-poker/1.0" },
    })
  ).text();
  expect(html.split("</head>")[0]).toContain("/card/today?format=og");
});

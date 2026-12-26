import { expect, test } from "@playwright/test";
import type { Resort, ResortSnow } from "@/lib/api";
import { cardFacts } from "@/lib/share/facts";
import { readText } from "@/lib/share/png-text";

// SPEC-share-cards: what an app that is sent a link reads, by the name it gives itself.
const APPS = {
  LINE: "facebookexternalhit/1.1;line-poker/1.0",
  "Instagram and Threads":
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  X: "Twitterbot/1.0",
};

for (const [app, agent] of Object.entries(APPS))
  test(`${app} is shown the resort's reported snow`, async ({
    request,
    baseURL,
  }) => {
    const res = await request.get("/?area=happo-one", {
      headers: { "User-Agent": agent },
    });
    // in the head: these apps run no script, and stop reading there
    const head = (await res.text()).split("</head>")[0];
    const tag = (name: string) =>
      head
        .match(
          new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`),
        )
        ?.at(1)
        ?.replaceAll("&amp;", "&") ?? "";
    expect(tag("og:title")).toContain("Happo-One");
    expect(tag("twitter:card")).toBe("summary_large_image");
    expect(tag("twitter:image")).toBe(tag("og:image"));

    // the address is production's: this server draws the same path
    const picture = new URL(tag("og:image"));
    expect(picture.protocol).toBe("https:");
    const card = await request.get(`${picture.pathname}${picture.search}`, {
      headers: { "User-Agent": agent },
    });
    expect(card.headers()["content-type"]).toBe("image/png");
    const png = await card.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);

    const [resorts, snow] = (await Promise.all(
      ["/api/resorts", "/api/snow/resorts"].map(async (path) =>
        (await request.get(`${baseURL}${path}`)).json(),
      ),
    )) as [Resort[], ResortSnow[]];
    const facts = cardFacts("happo-one", resorts, snow, new Date());
    const lines = readText(png)?.split("\n") ?? [];
    for (const fact of [facts?.newSnow, facts?.depth, facts?.lifts]) {
      const at = lines.indexOf(fact?.label ?? "");
      expect(lines[at + 1]).toBe(fact?.value);
      expect(lines).toContain(fact?.source);
    }
  });

test("a link to no resort is shown the valley", async ({ request }) => {
  const html = await (
    await request.get("/?area=niseko", {
      headers: { "User-Agent": APPS.LINE },
    })
  ).text();
  expect(html).toContain("/card/valley?format=og");
});

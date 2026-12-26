import { expect, test } from "@playwright/test";

// SPEC-share-cards: what an app that is sent a link reads, by the name it gives itself.
const APPS = {
  LINE: "facebookexternalhit/1.1;line-poker/1.0",
  "Instagram and Threads":
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  X: "Twitterbot/1.0",
};

for (const [app, agent] of Object.entries(APPS))
  test(`${app} is shown the resort's snow card`, async ({ request }) => {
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

    // the address is production's; share-card.spec.ts holds the picture against the report
    expect(tag("og:image")).toMatch(
      /^https:\/\/[^/]+\/card\/happo-one\?format=og&at=\d{4}-\d\d-\d\dT\d\d:[03]0Z$/,
    );
  });

test("a link to no resort is shown the valley", async ({ request }) => {
  const html = await (
    await request.get("/?area=niseko", {
      headers: { "User-Agent": APPS.LINE },
    })
  ).text();
  expect(html).toContain("/card/valley?format=og");
});

test("a link to the brief unfurls to its pick", async ({ request }) => {
  const html = await (
    await request.get("/today", {
      headers: { "User-Agent": "facebookexternalhit/1.1;line-poker/1.0" },
    })
  ).text();
  expect(html.split("</head>")[0]).toContain("/card/today?format=og");
});

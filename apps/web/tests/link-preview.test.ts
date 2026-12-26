import { readFileSync } from "node:fs";
import type { Metadata } from "next";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import type { Resort } from "@/lib/api";
import { shortResortName } from "@/lib/resort-name";
import { linkPreview, RESORT_NAMES } from "@/lib/share/link-preview";
import { secondsLeftInSlot, slotOf } from "@/lib/share/slot";

const NOW = new Date("2026-12-27T08:44:10+09:00");
const pictureOf = (m: Metadata) =>
  new URL(
    (m.openGraph?.images as { url: string }[])[0].url,
    m.metadataBase as URL,
  );

describe("a link's preview", () => {
  it("knows every resort of the catalogue by its short name", () => {
    const catalogue = JSON.parse(
      readFileSync("../../data/resorts.json", "utf8"),
    );
    const resorts: Resort[] = catalogue.resorts ?? catalogue;
    expect(RESORT_NAMES).toEqual(
      Object.fromEntries(
        resorts.map((r) => [r.id, shortResortName(r.name, "en")]),
      ),
    );
  });

  it("is the resort's for its view, with a whole address", () => {
    const m = linkPreview("happo-one", NOW);
    expect(m.title).toBe("Happo-One snow report · Hakuba Ski Map");
    expect(m.openGraph?.url).toBe("/?area=happo-one");
    const picture = pictureOf(m);
    expect(picture.origin).toBe("https://jp-ski-map.vercel.app");
    expect(picture.pathname).toBe("/card/happo-one");
    expect(picture.searchParams.get("format")).toBe("og");
  });

  it("is the valley's for no resort, or one that isn't", () => {
    for (const area of [null, "niseko", "constructor", "../x"])
      expect(pictureOf(linkPreview(area, NOW)).pathname).toBe("/card/valley");
  });

  it("has a new picture's address in each of the API's half hours, and only then", () => {
    const at = (iso: string) =>
      pictureOf(linkPreview("goryu", new Date(iso))).searchParams.get("at");
    expect(at("2026-12-27T08:30:00+09:00")).toBe("2026-12-26T23:30Z");
    expect(at("2026-12-27T08:59:59+09:00")).toBe("2026-12-26T23:30Z");
    expect(at("2026-12-27T09:00:00+09:00")).toBe("2026-12-27T00:00Z");
    expect(slotOf(NOW)).toBe("2026-12-26T23:30Z");
    expect(secondsLeftInSlot(NOW)).toBe(15 * 60 + 50);
  });
});

it("robots.txt lets link previews in and nobody else", () => {
  const rules = [robots().rules].flat();
  // LINE's name for itself has two parts: a reader of either finds its own
  for (const name of ["facebookexternalhit", "line-poker"])
    expect(rules.find((r) => r.allow === "/")?.userAgent).toContain(name);
  expect(rules.find((r) => r.userAgent === "*")).toEqual({
    userAgent: "*",
    disallow: "/",
  });
  const previews = rules.find((r) => r.allow === "/");
  expect(previews?.userAgent).toEqual(
    expect.arrayContaining(["facebookexternalhit", "Twitterbot"]),
  );
});

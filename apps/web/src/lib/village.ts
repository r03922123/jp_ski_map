import type { Resort, Suggestion } from "./api";
import { nowInHakuba } from "./depart-at";

// OSM point / footprint centre. These are landmarks, not verified entrances.
export const guide = [
  {
    id: "rhythm",
    name: "Rhythm Happo",
    nameJa: null,
    coord: { lat: 36.7009493, lng: 137.8426668 },
    categories: ["Rentals", "Shops"],
    detail:
      "Ski & snowboard rental · Boot fitting and accessories. Return by 10 am the morning after your rental ends.",
    url: "https://rhythmjapan.com/rhythm-happo-hakuba",
  },
  {
    id: "woody",
    name: "Woody Rentals",
    nameJa: null,
    coord: { lat: 36.701263, lng: 137.844573 },
    categories: ["Rentals"],
    detail:
      "Ski & snowboard rental · Ask about returns at another Woody branch.",
    url: "https://rentalshop-woody.jp/en",
  },
  {
    id: "delicia",
    name: "Delicia Hakuba",
    nameJa: "デリシア白馬店",
    coord: { lat: 36.701378, lng: 137.865133 },
    categories: ["Shops"],
    detail:
      "Supermarket · Usually 09:00–21:00. New Year exceptions, closed Jan 1.",
    url: "https://www.delicia-web.co.jp/shop/delicia-hakuba/",
  },
  {
    id: "happo-yu",
    name: "Happo-no-Yu",
    nameJa: "八方の湯",
    coord: { lat: 36.7008561, lng: 137.8456414 },
    categories: ["Onsen"],
    detail: "Hot spring · Happo village",
    url: "https://hakuba-happo-onsen.jp/english/access/",
  },
  {
    id: "luis",
    name: "Pizza House Luis",
    nameJa: "ピザハウス ルイス",
    coord: { lat: 36.6846733, lng: 137.8279594 },
    categories: ["Food"],
    detail: "Pizza at Hakuba47 base · Check kitchen hours before leaving.",
    url: "https://www.hakuba47.co.jp/winter/en/facility/restaurant/entry-209.html",
  },
].map((p) => ({
  ...p,
  kind: "place" as const,
  source: "village",
  match: null,
}));

export function findGuide(text: string): Suggestion[] | null {
  const q = text.trim().toLowerCase();
  if (!q) return null;
  const category = [
    [
      /^(?:(?:ski|snowboard|board|ski and snowboard) )?rentals?$|^レンタル$/,
      "Rentals",
    ],
    [/^(?:shopping|shops?)$/, "Shops"],
    [/^(?:food|restaurants?|pizza|dining)$/, "Food"],
    [/^(?:onsens?|hot springs?|温泉)$/, "Onsen"],
  ] as const;
  const tag = category.find(([pattern]) => pattern.test(q))?.[1];
  if (tag) return guide.filter((p) => p.categories.includes(tag));
  if (/^(groceries|grocery( store)?|supermarkets?|スーパー)$/.test(q))
    return guide.filter((p) => p.id === "delicia");
  if (/^(goggles|gloves|gear|ski shop)$/.test(q))
    return guide.filter((p) => p.id === "rhythm");
  const names = guide.filter(
    (p) => p.name.toLowerCase() === q || p.nameJa === q,
  );
  return names.length ? names : null;
}

export function publicPins(resorts: Resort[]): Suggestion[] {
  return [
    ...guide,
    ...resorts.flatMap((r) =>
      r.accessPoints.map((a) => ({
        id: `base-${r.id}-${a.id}`,
        name: `${r.name.en.replace(/^Hakuba /, "").replace(/ (Snow Resort|Mountain Resort|Snow Field|Ski Resort.*)$/, "")} · ${a.name.en}`,
        nameJa: r.name.ja,
        coord: a.coord,
        kind: "place" as const,
        source: "base",
        match: null,
        detail: null,
      })),
    ),
  ];
}

export function meetingUrl(base: string, id: string, at: string) {
  const url = new URL("/", base);
  url.search = new URLSearchParams({ meet: id, at }).toString();
  return url.href;
}
export function readMeeting(search: string) {
  const params = new URLSearchParams(search);
  const id = params.get("meet"),
    at = params.get("at");
  if (!id || !at || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at)) return null;
  const date = new Date(`${at}:00+09:00`);
  return Number.isFinite(date.getTime()) && nowInHakuba(date) === at
    ? { id, at }
    : null;
}

/** Keeps the seconds of `start` and rounds up once, at the end, so a few extra seconds
 * cannot make a connection look possible. */
export function afterVisit(start: Date, walkS: number, minutes: number) {
  const done = start.getTime() + walkS * 1000 + minutes * 60000;
  return nowInHakuba(new Date(Math.ceil(done / 60000) * 60000));
}

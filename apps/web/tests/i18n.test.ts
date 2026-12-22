import { expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ja } from "@/lib/i18n/ja";

// the same in both languages on purpose
const SAME = ["langEn", "langJa", "view3D"];

it("has no English text left in the Japanese dictionary", () => {
  const left = Object.keys(en).filter((k) => {
    const [a, b] = [en, ja].map((d) => {
      const v = d[k as keyof typeof en] as unknown;
      return typeof v === "function" ? v("1", "2") : v;
    });
    return a === b && !SAME.includes(k);
  });
  expect(left).toEqual([]);
});

// every `detail` label services/api can send (places/index.py, places/suggest.py, PlaceKind)
it("has a Japanese name for every kind of search result", () => {
  for (const label of [
    ...["Ski resort", "Ski resort base", "Bus stop", "Address", "Place"],
    ...["Hotel", "Guest House", "Hostel", "Apartment", "Chalet", "Other"],
    ...["Café", "Coffee shop", "Restaurant", "Fast food", "Bar", "Pub"],
    ...["Food court", "Bakery", "Onsen", "Spa", "Hot spring"],
  ])
    expect(ja.placeTypes[label], label).toMatch(/[ぁ-んァ-ヶ一-龠]/);
});

it("writes a date and time the Japanese way", () => {
  expect(ja.dateTimeText?.("2026-12-22T18:21")).toBe("2026/12/22(火) 18:21");
  expect(ja.dateTimeText?.("")).toBe("");
  expect(en.dateTimeText).toBeNull(); // English keeps the browser's own format
});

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

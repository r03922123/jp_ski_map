import { expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ja } from "@/lib/i18n/ja";
import { sourceSpan } from "@/lib/snow-source";

const at3am = new Date("2026-12-29T03:10:00+09:00");
const span = (at: string, until: string, locale: "en" | "ja" = "en") =>
  sourceSpan(
    { at: `${at}:00+09:00`, until: `${until}:00+09:00` },
    at3am,
    locale,
  );

it("says both days when reports run past midnight", () => {
  const night = ["2026-12-28T06:59", "2026-12-29T02:09"] as const;
  expect(span(...night)).toBe("28 Dec 06:59–29 Dec 02:09");
  expect(span(...night, "ja")).toBe("12/28 06:59–12/29 02:09");
});

it("says one day once, and today not at all", () => {
  expect(span("2026-12-28T06:59", "2026-12-28T16:09")).toBe(
    "28 Dec 06:59–16:09",
  );
  expect(span("2026-12-29T02:08", "2026-12-29T02:09")).toBe("02:08–02:09");
  expect(span("2026-12-28T06:59", "2026-12-28T06:59")).toBe("28 Dec 06:59");
});

it("counts down to a far bus in hours", () => {
  expect([0, 6, 59, 60, 239].map(en.inMinutes)).toEqual([
    ...["Now", "in 6 min", "in 59 min", "1 h", "3 h 59 min"],
  ]);
  expect([6, 239].map(ja.inMinutes)).toEqual(["あと6分", "3時間59分"]);
});

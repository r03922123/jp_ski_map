import { expect, it } from "vitest";
import { confirmed, iwatake } from "@/lib/course-report";

const time = Date.parse("2026-12-31T07:40:00+09:00");
it("limits highlights to explicit opens, counts distinct IDs and excludes conflicting or partial reports", () => {
  const rows = [
    ["x", "open"],
    ["y", "closed"],
    ["y", "open"],
    ["z", "partial"],
    ["w", "closed"],
  ] as const;
  expect(
    confirmed(["x", "x", "y", "z", "w", "u"], { ...iwatake, rows }, time),
  ).toEqual({ open: ["x"], unknown: 3 });
  expect(confirmed(["w"], { ...iwatake, rows }, time)).toEqual({
    open: [],
    unknown: 0,
  });
  expect(confirmed(["other"], iwatake, time)).toBeNull();
});
it("rejects stale, future and undated reports", () => {
  const ids = iwatake.rows.map(([id]) => id);
  expect(confirmed(ids, iwatake, time)?.open).toHaveLength(2);
  for (const now of [time - 1, time + 90 * 60000])
    expect(confirmed(ids, iwatake, now)).toBeNull();
  expect(confirmed(ids, { ...iwatake, at: "" }, time)).toBeNull();
});

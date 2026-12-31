import { expect, it } from "vitest";
import { confirmed } from "@/lib/course-report";

const sample = {
  at: "2026-12-31T07:40:00+09:00",
  rows: [
    ["east", "open"],
    ["north", "open"],
    ["white", "closed"],
  ],
} as const;
const time = Date.parse(sample.at);
it("limits highlights to explicit opens, counts distinct IDs and excludes conflicting or partial reports", () => {
  const rows = [
    ["x", "open"],
    ["y", "closed"],
    ["y", "open"],
    ["z", "partial"],
    ["w", "closed"],
  ] as const;
  expect(
    confirmed(["x", "x", "y", "z", "w", "u"], { ...sample, rows }, time),
  ).toEqual({ open: ["x"], unknown: 3 });
  expect(confirmed(["w"], { ...sample, rows }, time)).toEqual({
    open: [],
    unknown: 0,
  });
  expect(confirmed(["other"], sample, time)).toBeNull();
});
it("rejects stale, future and undated reports", () => {
  const ids = sample.rows.map(([id]) => id);
  expect(confirmed(ids, sample, time)?.open).toHaveLength(2);
  for (const now of [time - 1, time + 90 * 60000])
    expect(confirmed(ids, sample, now)).toBeNull();
  expect(confirmed(ids, { ...sample, at: "" }, time)).toBeNull();
});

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

import { parseIwatake } from "@/lib/iwatake";

it("uses only the dated course table and rejects changed or conflicting markup", () => {
  const stamp = '<span class="course_update_data">2026.12.31 07:40</span>';
  const row =
    '<tr><td class="course_name"><a>ノースゲレンデ</a></td><td class="course_state ok">◯<input id="area8"></td><td></td></tr>';
  const html = `${stamp}<table id="course_states_list_mountain">${row}</table>`;
  expect(parseIwatake(html)?.rows[0]).toEqual([
    "afb14021b14d0edd4950e4d826c2dbd0315b1245",
    "open",
  ]);
  expect(parseIwatake(row)).toBeNull();
  expect(parseIwatake(html.replace("area8", "lift1"))).toBeNull();
  expect(parseIwatake(html.replace("◯", "×"))).toBeNull();
});

it("retains a fresh partial-only report without confirming any runs", () => {
  expect(
    confirmed(["x", "y"], { ...sample, rows: [["x", "partial"]] }, time),
  ).toEqual({ open: [], unknown: 2 });
});

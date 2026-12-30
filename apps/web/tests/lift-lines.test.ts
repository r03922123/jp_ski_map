import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ResortSnow } from "@/lib/api";
import { currentLifts, lineLights, useLiftClock } from "@/lib/lift-lines";

const source = "Reported by the resort (hakubavalley.com)";
const asOf = "2026-12-30T08:00:00+09:00";
const now = new Date(asOf);
const lifts = {
  source,
  asOf,
  open: 1,
  total: 3,
  validUntil: "2026-12-30T08:15:00+09:00",
  records: [
    {
      source,
      asOf,
      lineId: "aaaaaaa",
      name: "A",
      status: "OPEN",
      reportedStatus: "OPEN",
    },
    {
      source,
      asOf,
      lineId: "bbbbbbb",
      name: "B",
      status: "CLOSED",
      reportedStatus: "CLOSED",
    },
    {
      source,
      asOf,
      lineId: null,
      name: "C",
      status: "UNKNOWN",
      reportedStatus: "CLOSED",
    },
  ],
} as NonNullable<ResortSnow["lifts"]>;
const snow = (value: typeof lifts) => [
  { resortId: "r", lifts: value } as ResortSnow,
];
it("lights only named matches and never paints a fraction", () => {
  expect([...lineLights(snow(lifts), now)]).toEqual([
    ["r:aaaaaaa", "all"],
    ["r:bbbbbbb", "none"],
  ]);
  expect(lineLights(snow({ ...lifts, records: [] }), now).size).toBe(0);
  expect(lineLights(snow({ ...lifts, validUntil: null }), now).size).toBe(0);
  expect(lineLights(snow({ ...lifts, source: "model" }), now).size).toBe(0);
});
it("expires cached rows at the deadline and JST midnight and rejects future stamps", () => {
  for (const at of [
    new Date(lifts.validUntil ?? ""),
    new Date(now.getTime() - 1),
    new Date("2026-12-31T00:00:00+09:00"),
  ]) {
    expect(lineLights(snow(lifts), at).size).toBe(0);
    expect(currentLifts(lifts, at)).toBeNull();
  }
  expect(currentLifts({ ...lifts, validUntil: null }, now)?.open).toBe(1);
});

it("turns off a cached line while the page stays open", () => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  try {
    const hook = renderHook(() => {
      const rows = snow(lifts);
      return lineLights(rows, useLiftClock(rows));
    });
    act(() => vi.advanceTimersByTime(1));
    expect(hook.result.current.size).toBe(2);
    act(() => vi.advanceTimersByTime(900000));
    expect(hook.result.current.size).toBe(0);
    hook.unmount();
  } finally {
    vi.useRealTimers();
  }
});

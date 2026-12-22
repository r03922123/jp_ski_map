import { beforeEach, expect, it, vi } from "vitest";
import { fetchBusOptions, fetchResorts } from "@/lib/api";
import { readCacheTimestamp } from "@/lib/offline";

const station = { lat: 36.69568, lng: 137.86327 };
const hotel = { lat: 36.7016, lng: 137.8467 };
const at = (hhmm: string) => `2026-12-22T${hhmm}`;
const bus = (hhmm: string) => ({
  departsAt: `${at(hhmm)}:00+09:00`,
  walkS: 60,
  waitS: 0,
});
const answer = {
  status: "ok",
  resorts: [{ options: [bus("16:20"), bus("17:00")] }],
};

const reply = (body: unknown, status = 200, headers = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers }));
const down = () =>
  vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")));

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", reply(answer));
  await fetchBusOptions(station, at("16:00"));
});

it("never answers a server error with kept buses", async () => {
  vi.stubGlobal("fetch", reply({ error: "upstream" }, 500));
  await expect(fetchBusOptions(station, at("16:00"))).rejects.toThrow(
    "upstream",
  );
});

it("offline, never shows another start's or another day's buses", async () => {
  vi.stubGlobal("fetch", down());
  await expect(fetchBusOptions(hotel, at("16:00"))).rejects.toThrow();
  await expect(fetchBusOptions(station, "2026-12-23T16:00")).rejects.toThrow();
  await expect(fetchBusOptions(station, at("15:00"))).rejects.toThrow();
});

it("offline later that day, keeps the buses still to come and recounts the wait", async () => {
  vi.stubGlobal("fetch", reply({ error: "offline" }, 503));
  const kept = await fetchBusOptions(station, at("16:30"));
  expect(kept.resorts.flatMap((r) => r.options)).toEqual([
    { ...bus("17:00"), waitS: 29 * 60 },
  ]);
});

it("a service worker's saved copy doesn't move the 'cached as of' time", async () => {
  localStorage.setItem("hakuba:cached-as-of", "2026-12-22T01:00:00Z");
  vi.stubGlobal("fetch", reply([], 200, { "X-Hakuba-Cached": "1" }));
  await fetchResorts();
  expect(readCacheTimestamp()).toBe("2026-12-22T01:00:00Z");
});

it("offline, still has the hotel's buses after the home screen loaded the station's", async () => {
  await fetchBusOptions(hotel, at("16:00"));
  await fetchBusOptions(station, at("16:05"));
  vi.stubGlobal("fetch", down());
  const kept = await fetchBusOptions(hotel, at("16:10"));
  expect(kept.resorts[0].options).toHaveLength(2);
});

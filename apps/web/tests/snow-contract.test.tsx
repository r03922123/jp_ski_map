import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resortSnowQuery, useResortSnow } from "@/lib/snow-contract";
import { reportedSnow } from "./fixtures/snow";

const load = () => {
  const client = new QueryClient();
  return renderHook(() => useResortSnow(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
};
const answer = (body: unknown, status = 200) =>
  vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status }));

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it("reads /api/snow/resorts and hands its record on unchanged", async () => {
  const fetch = answer([reportedSnow()]);
  vi.stubGlobal("fetch", fetch);
  const { result } = load();
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  expect(result.current.byResort.get("happo-one")).toEqual(reportedSnow());
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    "/api/snow/resorts",
  ]);
});

it("shows three reloads the same values without asking again", async () => {
  const fetch = answer([reportedSnow()]);
  vi.stubGlobal("fetch", fetch);
  for (let reload = 0; reload < 3; reload++) {
    const { result } = load();
    await waitFor(() => expect(result.current.items).toEqual([reportedSnow()]));
  }
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("has no values, rather than made-up ones, when the API fails", async () => {
  vi.stubGlobal("fetch", answer({ detail: "down" }, 502));
  await expect(resortSnowQuery.queryFn()).rejects.toThrow();
  expect(load().result.current.items).toEqual([]);
});

it("ignores a stored copy with another shape", async () => {
  window.localStorage.setItem(
    "hakuba:snow-contract:v3",
    JSON.stringify({ savedAt: Date.now(), items: [{ resortId: "happo-one" }] }),
  );
  vi.stubGlobal("fetch", answer([reportedSnow()]));
  expect(await resortSnowQuery.queryFn()).toEqual([reportedSnow()]);
});

it("does not keep the service worker's saved copy as if it were new", async () => {
  const saved = new Response(JSON.stringify([reportedSnow()]), {
    headers: { "X-Hakuba-Cached": "1" },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => saved),
  );
  expect(await resortSnowQuery.queryFn()).toEqual([reportedSnow()]);
  expect(window.localStorage.getItem("hakuba:snow-contract:v3")).toBeNull();
});

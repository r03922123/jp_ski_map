import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLiveForecast } from "@/components/parchment/live";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("asks again soon for a forecast a source is late for, a few times", async () => {
  const fetch = vi.fn(async () => Response.json({ waiting: true }));
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient();
  const { unmount } = renderHook(() => useLiveForecast("niseko-united"), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(fetch).toHaveBeenCalledTimes(5);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(fetch).toHaveBeenCalledTimes(6); // then every ten minutes
  unmount();
});

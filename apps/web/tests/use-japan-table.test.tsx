import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { blockOf } from "@/lib/block";
import { useJapanTable } from "@/lib/use-japan-table";
import { japanForecast, japanSnow, niseko } from "./japan-fixture";

const block = blockOf("niseko-united", [140.590049, 42.947887, 0.166791, -238]);
vi.mock("@/lib/block", async (original) => ({
  ...(await original<typeof import("@/lib/block")>()),
  groundQuery: (id: string) => ({
    queryKey: ["ground", id],
    queryFn: async () => ({
      block,
      heights: { width: 2, height: 2, m: new Float32Array(4) },
    }),
  }),
}));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("has the temperature and the wind of the same hour, on a page open since an earlier one", async () => {
  vi.useFakeTimers({
    now: new Date("2026-12-29T21:10:00+09:00"),
    toFake: ["Date"],
  });
  const [first] = japanForecast.hours;
  const later = {
    ...first,
    at: "2026-12-29T21:00:00+09:00",
    tempC: -16,
    windMs: 9,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ ...japanForecast, hours: [first, later] }),
    ),
  );
  const client = new QueryClient();
  const { result } = renderHook(
    () =>
      useJapanTable({
        id: niseko.id,
        resorts: [niseko],
        snow: japanSnow,
        lines: [],
        linesWaiting: false,
        locale: "en",
      }),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() =>
    expect(result.current.table?.weather[0]?.windSpeedMs).toBe(9),
  );
  expect(result.current.table?.record.temperatureC).toBe(-16);
  // the base's temperature and the wind's direction were the earlier hour's
  expect(result.current.table?.weather[0]).toMatchObject({
    summitTempC: -16,
    baseTempC: null,
    windDirDeg: null,
  });
});

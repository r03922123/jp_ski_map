import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Providers } from "@/components/Providers";
import { useBusTrip } from "@/lib/use-bus-trip";
import fixture from "../e2e/fixtures/bus-options-2026-03-20.json";

const ORIGIN = { lat: 36.6985, lng: 137.8376 };

let online = true;
let answer: () => Promise<Response>;
let asked = 0;

function setOnline(now: boolean) {
  online = now;
  window.dispatchEvent(new Event(now ? "online" : "offline"));
}

const noNetwork = () => Promise.reject(new TypeError("Failed to fetch"));
const buses = async () => Response.json(fixture);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  window.localStorage.clear();
  asked = 0;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.stubGlobal("fetch", (url: string) => {
    if (!url.startsWith("/api/bus/options")) return noNetwork();
    asked++;
    return answer();
  });
});

afterEach(() => {
  setOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function openBuses() {
  const { result } = renderHook(
    () =>
      useBusTrip({
        mode: "bus",
        origin: ORIGIN,
        originName: null,
        busPlace: null,
        busEnd: null,
        busChoice: null,
        busStop: null,
        showNight: false,
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <Providers>{children}</Providers>
      ),
    },
  );
  return () => result.current.results.bus;
}

it("asks again when the first request after a reconnect still fails", async () => {
  answer = noNetwork;
  const bus = openBuses();
  act(() => setOnline(false));
  await waitFor(() => expect(bus().status).toBe("error"));
  const offline = asked;
  act(() => setOnline(true));
  await waitFor(() => expect(asked).toBe(offline + 1));
  answer = buses;
  await act(() => vi.advanceTimersByTimeAsync(1500));
  await waitFor(() => expect(bus().status).toBe("success"));
});

it("asks again when a request sent offline fails after the reconnect", async () => {
  let fail = () => {};
  answer = () =>
    new Promise((_, reject) => {
      fail = () => reject(new TypeError("Failed to fetch"));
    });
  const bus = openBuses();
  act(() => setOnline(false));
  await waitFor(() => expect(asked).toBe(1));
  answer = buses;
  act(() => setOnline(true));
  fail();
  await act(() => vi.advanceTimersByTimeAsync(1500));
  await waitFor(() => expect(bus().status).toBe("success"));
});

it("says it failed, not 'loading', when the signal goes between two tries", async () => {
  answer = noNetwork;
  const bus = openBuses();
  await waitFor(() => expect(asked).toBe(1));
  act(() => setOnline(false));
  await act(() => vi.advanceTimersByTimeAsync(1500));
  await waitFor(() => expect(bus().status).toBe("error"));
});

it("a server's error is said at once, and Try again asks once more", async () => {
  answer = async () => Response.json({}, { status: 500 });
  const bus = openBuses();
  await waitFor(() => expect(bus().status).toBe("error"));
  expect(asked).toBe(1);
  answer = buses;
  const failed = bus();
  act(() => {
    if (failed.status === "error") failed.retry();
  });
  await waitFor(() => expect(bus().status).toBe("success"));
});

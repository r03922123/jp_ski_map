import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { japanForecastQuery } from "@/lib/api";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Requests in five minutes when the first answer is incomplete (in eleven, when it is whole) and `next` gives the others. */
async function requests(next: () => Response, waiting = true) {
  const fetch = vi.fn(async () => next());
  fetch.mockImplementationOnce(async () => Response.json({ waiting }));
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient();
  const stop = new QueryObserver(
    client,
    japanForecastQuery("niseko-united"),
  ).subscribe(() => {});
  await vi.advanceTimersByTimeAsync(waiting ? 5 * 60_000 : 11 * 60_000);
  stop();
  client.clear();
  return fetch.mock.calls.length;
}

it("asks for an incomplete forecast four more times at most", async () => {
  expect(await requests(() => Response.json({ waiting: true }))).toBe(5);
});

it("counts the failed repeats too, each with its one retry", async () => {
  expect(await requests(() => new Response("{}", { status: 502 }))).toBe(9);
});

it("asks for a whole forecast again after ten minutes, while the page is in view", async () => {
  expect(await requests(() => Response.json({ waiting: false }), false)).toBe(
    2,
  );
});

it("asks quickly again each time a source is late, however long the page has been open", async () => {
  // the sixth answer, after fifty minutes, comes without the model
  let n = 0;
  const fetch = vi.fn(async () => Response.json({ waiting: ++n === 6 }));
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient();
  const stop = new QueryObserver(
    client,
    japanForecastQuery("niseko-united"),
  ).subscribe(() => {});
  await vi.advanceTimersByTimeAsync(50 * 60_000 + 1000);
  expect(fetch).toHaveBeenCalledTimes(6);
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetch).toHaveBeenCalledTimes(7);
  stop();
  client.clear();
});

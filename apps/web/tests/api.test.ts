import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  fetchBusOptions,
  fetchBusToPlace,
  fetchPath,
  fetchSuggestions,
  generateAvatar,
} from "@/lib/api";

describe("fetchBusOptions", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubFetch() {
    const fetchMock = vi.fn(
      async (_url: string) =>
        new Response(
          JSON.stringify({ status: "ok", nextServiceDate: null, resorts: [] }),
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("sends the chosen hotel's name so its own pickup stop counts as walk 0", async () => {
    const fetchMock = stubFetch();

    await fetchBusOptions(
      { lat: 36.7, lng: 137.84 },
      "2026-03-20T08:00",
      "Double Black Hotel",
    );

    const url = new URL(fetchMock.mock.calls[0][0], "http://x");
    expect(url.searchParams.get("name")).toBe("Double Black Hotel");
    expect(url.searchParams.get("at")).toBe("2026-03-20T08:00:00+09:00");
  });

  it("omits the name for a dropped pin", async () => {
    const fetchMock = stubFetch();

    await fetchBusOptions({ lat: 36.7, lng: 137.84 }, "2026-03-20T08:00", null);

    expect(
      new URL(fetchMock.mock.calls[0][0], "http://x").searchParams.has("name"),
    ).toBe(false);
  });

  it("asks the server for free shuttles only, so it filters before its cap", async () => {
    const fetchMock = stubFetch();
    const from = { lat: 36.7, lng: 137.84 };

    await fetchBusOptions(from, "2026-03-20T08:00", null);
    await fetchBusOptions(from, "2026-03-20T08:00", null, true);
    await fetchBusToPlace(from, from, "2026-03-20T08:00", null, null, true);

    const sent = fetchMock.mock.calls.map((c) =>
      new URL(c[0], "http://x").searchParams.get("freeOnly"),
    );
    expect(sent).toEqual([null, "true", "true"]);
  });
});

describe("API responses", () => {
  afterEach(() => vi.unstubAllGlobals());
  const points = [
    { lat: 36.7, lng: 137.84 },
    { lat: 36.71, lng: 137.85 },
  ];

  it("returns suggestions and encodes the query", async () => {
    const result = [{ name: "Hotel A" }];
    const fetch = vi.fn().mockResolvedValue(Response.json(result));
    vi.stubGlobal("fetch", fetch);
    expect(await fetchSuggestions("Hotel A", null)).toEqual(result);
    expect(fetch).toHaveBeenCalledWith("/api/places/suggest?q=Hotel%20A");
  });

  it.each([
    false,
    true,
  ])("posts the ordered path with stopAtPoints=%s", async (stopAtPoints) => {
    const result = { mode: "walk" };
    const fetch = vi.fn().mockResolvedValue(Response.json(result));
    vi.stubGlobal("fetch", fetch);
    expect(
      await fetchPath(
        "walk",
        points,
        stopAtPoints ? { stopAtPoints } : undefined,
      ),
    ).toEqual(result);
    expect(fetch).toHaveBeenCalledWith("/api/route/path", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "walk", points, stopAtPoints }),
    });
  });

  describe.each([
    { method: "GET", request: () => fetchSuggestions("hotel", null) },
    { method: "POST", request: () => fetchPath("walk", points) },
  ])("$method errors", ({ request }) => {
    it.each([
      ['{"error":"no_route","detail":"extra"}', "no_route"],
      ["Bad gateway", "http_502"],
    ])("preserves the status and code for %s", async (body, code) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(body, { status: 502 })),
      );
      const result = request();
      await expect(result).rejects.toBeInstanceOf(ApiError);
      await expect(result).rejects.toMatchObject({ code, status: 502 });
    });
  });

  it("prefers detail for avatar errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: "bad_photo", detail: "too large" },
            { status: 413 },
          ),
        ),
    );
    await expect(generateAvatar(new Blob())).rejects.toMatchObject({
      code: "too large",
      status: 413,
    });
  });
});

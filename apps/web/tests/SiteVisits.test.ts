import { afterEach, expect, it, vi } from "vitest";
import { visit } from "@/components/SiteVisits";

afterEach(() => vi.unstubAllGlobals());

it("sends only the page, not the trip in its address", () => {
  const url = "https://example.org/?from=36.69568,137.86327&resort=iwatake#a";
  const sent = visit({ type: "pageview", url });
  expect(sent).toEqual({ type: "pageview", url: "https://example.org/" });
});

it("does not count our own browser tests", () => {
  vi.stubGlobal("navigator", { webdriver: true });
  const url = "https://example.org/today";
  expect(visit({ type: "pageview", url })).toBeNull();
});

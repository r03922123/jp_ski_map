import type { Page } from "@playwright/test";

type Watched = { __early: string[] };

/** Before `goto`: saves one place, and notes each moment its star shows more than the ground. */
export const watchTheStar = (page: Page) =>
  page.addInitScript(() => {
    const star = {
      id: "stop-jr-hakuba",
      name: "JR Hakuba Station",
      kind: "stop",
      coord: { lat: 36.6982, lng: 137.8617 },
      lists: ["favorites"],
      savedAt: "2026-12-26T00:00:00Z",
    };
    const list = { id: "favorites", name: "Favorites", icon: "heart" };
    localStorage.setItem(
      "hakuba:saved",
      JSON.stringify({
        version: 1,
        lists: [{ ...list, hidden: false, builtIn: true }],
        places: [star],
      }),
    );
    const w = window as unknown as Watched;
    w.__early = [];
    const shown = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return 0;
      const { visibility, opacity } = getComputedStyle(el);
      return visibility === "visible" ? Number(opacity) : 0;
    };
    setInterval(() => {
      const star = shown("[data-saved-marker]");
      const ground = shown(".maplibregl-canvas");
      if (star > ground + 0.1) w.__early.push(`${star} over ${ground}`);
    }, 10);
  });

/** The moments the star was there before the ground under it. */
export const starBeforeGround = (page: Page) =>
  page.evaluate(() => (window as unknown as Watched).__early);

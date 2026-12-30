import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  hachures,
  inked,
  metresAUnit,
  nearTo,
  onSheet,
} from "@/components/parchment/hachures";
import { pointsOf } from "@/components/parchment/ink-data";
import { SHEET } from "@/components/parchment/project";
import {
  depthInk,
  drawnLines,
  oneName,
  ResortSheet,
} from "@/components/parchment/ResortSheet";
import { blockOf, fromBlock } from "@/lib/block";
import { japanForecast, japanSnow, niseko, unlisted } from "./japan-fixture";

// SPEC-parchment-map "Every resort in Japan"
vi.mock("@/components/parchment/fonts", () => ({
  display: { variable: "" },
  text: { variable: "" },
}));
const block = blockOf("niseko-united", [140.590049, 42.947887, 0.166791, -238]);
/** A cone of 1200 m in the middle of the block. */
const cone = (() => {
  const [width, height] = [200, 262];
  const m = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      m[y * width + x] = Math.max(
        20,
        1200 - 20 * Math.hypot(x - 99.5, y - 130.5),
      );
  return { width, height, m };
})();
vi.mock("@/lib/block", async (original) => ({
  ...(await original<typeof import("@/lib/block")>()),
  groundQuery: (id: string) => ({
    queryKey: ["ground", id],
    queryFn: async () => ({ block, heights: cone }),
  }),
}));

const NOW = new Date("2026-12-29T18:00:00+09:00");
const line = {
  type: "Feature" as const,
  properties: {
    id: "run1",
    kind: "run" as const,
    name: "ジャンボ, Jumbo",
    resortId: "niseko-united",
  } as never,
  geometry: {
    type: "LineString" as const,
    coordinates: [0.4, 0.45, 0.5].map((v) => fromBlock(block, v, v)),
  },
};

describe("the slopes' strokes", () => {
  const strokes = hachures(block, cone, { every: 60, close: 12, wide: 40 });

  it("run downhill, away from the top", () => {
    const top = { x: SHEET.width / 2, y: SHEET.height / 2 };
    const off = (p: { x: number; y: number }) =>
      Math.hypot(p.x - top.x, p.y - top.y);
    expect(strokes.length).toBeGreaterThan(200);
    for (const { from, to } of strokes)
      expect(off(to)).toBeGreaterThan(off(from));
  });

  it("are the same every time, and none is on the flat", () => {
    expect(hachures(block, cone, { every: 60, close: 12, wide: 40 })).toEqual(
      strokes,
    );
    const plain = { ...cone, m: cone.m.map(() => 300) };
    expect(hachures(block, plain, { every: 60, close: 12, wide: 40 })).toEqual(
      [],
    );
  });

  it("are drawn darker on the side away from the light", () => {
    const deg = (east: boolean) => {
      const side = strokes.filter(({ from, to }) =>
        east ? to.x > from.x && to.y > from.y : to.x < from.x && to.y < from.y,
      );
      return side.reduce((sum, s) => sum + s.deg, 0) / side.length;
    };
    expect(deg(true)).toBeGreaterThan(deg(false) + 5);
  });

  it("become paths, and can keep to the runs", () => {
    expect(inked(strokes).every((p) => /^m[-\d]+ [-\d]+l/.test(p.d))).toBe(
      true,
    );
    const near = nearTo([{ x: 500, y: 500 }], 100);
    expect(near({ x: 560, y: 500 })).toBe(true);
    expect(near({ x: 700, y: 500 })).toBe(false);
  });
});

describe("a resort's own sheet", () => {
  afterEach(() => vi.unstubAllGlobals());
  const show = (id: string, answers: Record<string, unknown>) => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        const body = answers[path];
        return new Response(JSON.stringify(body ?? {}), {
          status: body ? 200 : 502,
        });
      }),
    );
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
        }
      >
        <ResortSheet id={id} initialOpen />
      </QueryClientProvider>,
    );
  };

  it("is as wide as the block", () => {
    expect(onSheet(block, ...fromBlock(block, 1, 0.5))).toEqual({
      x: expect.closeTo(SHEET.width, 3),
      y: expect.closeTo(SHEET.height / 2, 3),
    });
    expect(metresAUnit(block)).toBeCloseTo(5.68, 1);
  });

  it("inks a depth that is reported and not old, and nothing else", () => {
    const [report] = japanSnow.resorts;
    expect(depthInk(report, japanSnow.asOf, NOW)).toEqual({
      reported: true,
      tone: 0.75, // the lower area's 150 cm
    });
    expect(depthInk(undefined, japanSnow.asOf, NOW).reported).toBe(false);
    expect(depthInk(report, "2026-12-20T07:00:00+09:00", NOW).reported).toBe(
      false,
    );
  });

  it("names a line in the reader's language", () => {
    expect(oneName("ジャンボ, Jumbo", "en")).toBe("Jumbo");
    expect(oneName("Jumbo, ジャンボ", "ja")).toBe("ジャンボ");
    expect(oneName("夏道コース", "en")).toBe("夏道コース");
  });

  it("draws the lines on it as the ink files do", () => {
    const [run] = drawnLines({ block, heights: cone }, [line]);
    expect(pointsOf(run.d)[0].x).toBeCloseTo(0.4 * SHEET.width, -1);
  });

  it("shows the report, its source, the lines and the way to the 3D table", async () => {
    show("niseko-united", {
      "/api/japan/resorts": [niseko, unlisted],
      "/api/japan/snow": japanSnow,
      "/api/japan/ski-lines/JP-01": { features: [line] },
    });
    const card = await screen.findByRole("region", {
      name: "Snow report: Niseko United",
    });
    await waitFor(() => expect(card).toHaveTextContent("150–270"));
    expect(card).toHaveTextContent(/Checked · Weathernews/);
    expect(card).not.toHaveTextContent(/Updated · Weathernews/);
    expect(card).toHaveTextContent("Some runs open");
    await waitFor(() =>
      expect(
        document.querySelector("[data-ink-resort='niseko-united']"),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("link", { name: "See it on the 3D map" }),
    ).toHaveAttribute("href", "/?view=table&jp=niseko-united");
    await waitFor(() =>
      expect(
        document.querySelectorAll("[data-ink-ground] path").length,
      ).toBeGreaterThan(0),
    );
  });

  it("has the new snow as an estimate, the ski day, and a link to share", async () => {
    show("niseko-united", {
      "/api/japan/resorts": [niseko],
      "/api/japan/snow": japanSnow,
      "/api/japan/resorts/niseko-united/forecast": japanForecast,
    });
    await waitFor(() =>
      expect(document.querySelector("[data-snow-new]")).toHaveTextContent(
        /17 cm.*est\..*Open-Meteo/,
      ),
    );
    expect(document.querySelector("[data-ski-day]")).not.toBeNull();
    expect(document.querySelector("[data-lift-status]")).toHaveTextContent(
      "Nobody we read publishes how many lifts run here",
    );
    expect(
      screen.getByRole("link", {
        name: /lift status, cameras.*official site/i,
      }),
    ).toHaveAttribute("href", expect.stringMatching(/^https?:/));
    expect(
      screen.getByRole("button", { name: "Share this resort" }),
    ).toBeInTheDocument();
  });

  it("says what failed, and what isn't there", async () => {
    show("niseko-united", { "/api/japan/resorts": [niseko] });
    expect(
      await screen.findByText("Couldn't load the runs and lifts."),
    ).toBeInTheDocument();
    expect(document.querySelector("[data-snow-depth]")).toHaveTextContent("—");
    expect(
      await screen.findByText("Couldn't load the forecast."),
    ).toBeInTheDocument();
  });

  it("knows no resort of another name", async () => {
    show("nowhere", { "/api/japan/resorts": [niseko] });
    expect(
      await screen.findByText("No ski resort has this address."),
    ).toBeInTheDocument();
  });
});

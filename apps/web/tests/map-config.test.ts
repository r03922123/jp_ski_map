import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ja } from "@/lib/i18n/ja";
import {
  BASE_SOURCE,
  HAKUBA_VIEW,
  MAP_STYLE_URL,
  MAPLIBRE_WORKER_URL,
  mapAttribution,
} from "@/lib/map-config";

describe("map-config", () => {
  it("centers the initial view on Hakuba Valley", () => {
    expect(HAKUBA_VIEW).toEqual({
      latitude: 36.7,
      longitude: 137.86,
      zoom: 11,
    });
  });

  it("uses our versioned style: the shaded ground under land cover, water and labels", () => {
    expect(MAP_STYLE_URL).toBe("/map/style.json");
    const { layers, sources } = JSON.parse(
      readFileSync("public/map/style.json", "utf8"),
    ) as {
      layers: { id: string }[];
      sources: Record<string, object>;
    };
    expect(layers.slice(0, 4).map((l) => l.id)).toEqual([
      "background",
      "table-redraw", // empty: ProjectionLayers.tsx
      "shade-far",
      "shade",
    ]);
    expect(sources.terrain).toMatchObject({
      encoding: "terrarium",
      maxzoom: 12,
    });
    expect(sources).toHaveProperty(BASE_SOURCE);
  });

  it("draws, and saves for offline, terrain files that are there", () => {
    const named = (path: string) =>
      new Set(
        readFileSync(path, "utf8").match(/\/map\/[\w-]+\.pmtiles/g) ?? [],
      );
    const files = named("public/map/style.json");
    expect(files.size).toBe(2);
    expect(named("public/sw.js")).toEqual(files);
    for (const f of files) expect(existsSync(`public${f}`)).toBe(true);
  });
});

describe.each([
  ["English", en, "Runs:"],
  ["Japanese", ja, "コース:"],
])("map attribution in %s", (_name, words, first) => {
  const html = mapAttribution(words.mapCredits);

  it("says what each credit is for in the page's language", () => {
    expect(html.startsWith(first)).toBe(true);
    if (words === ja)
      expect(html).not.toMatch(/(Runs|Snow|Shuttle|Places|Terrain|licences)\b/);
  });

  const links = () => {
    const box = document.createElement("div");
    box.innerHTML = html;
    return [...box.querySelectorAll("a")];
  };
  const hrefOf = (text: string) =>
    links().find((a) => a.textContent === text)?.href;

  it("links the licences of the Overture places (ADR-0004)", () => {
    expect(hrefOf("Overture Maps Foundation")).toBe(
      "https://overturemaps.org/",
    );
    expect(hrefOf(words.mapCredits.licences)).toBe(
      "https://github.com/r03922123/jp_ski_map/blob/main/DATA-LICENSES.md",
    );
  });

  it("credits OpenSkiMap for the runs and lifts (SPEC-ski-runs)", () => {
    expect(hrefOf("OpenSkiMap")).toBe("https://openskimap.org/");
  });

  it("still credits the snow and shuttle sources", () => {
    expect(hrefOf("Open-Meteo")).toBe("https://open-meteo.com/");
    expect(hrefOf("Hakuba Valley")).toContain("hakubavalley.com");
  });

  it("gives Copernicus' notice word for word (its licence, article 6b)", () => {
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(box.textContent).toContain(
      "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved",
    );
  });

  it("opens every link in a new tab without an opener", () => {
    expect(links().length).toBeGreaterThan(0);
    expect(links().map((a) => [a.target, a.rel])).toEqual(
      links().map(() => ["_blank", "noopener"]),
    );
  });
});

describe("maplibre worker", () => {
  it("is served from public/ rather than resolved next to the bundled module", () => {
    expect(MAPLIBRE_WORKER_URL).toBe("/maplibre/maplibre-gl-worker.mjs");
  });
});

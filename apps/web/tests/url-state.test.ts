import { describe, expect, it } from "vitest";
import {
  DEFAULT_RANK,
  parseViewState,
  serializeViewState,
  type ViewState,
} from "@/lib/url-state";

describe("parseViewState", () => {
  it("reads origin, mode and resort", () => {
    expect(
      parseViewState("?from=36.69,137.87&mode=walk&resort=happo-one"),
    ).toEqual({
      origin: { lat: 36.69, lng: 137.87 },
      mode: "walk",
      resortId: "happo-one",
      rank: DEFAULT_RANK,
      point: null,
      stops: [],
      originId: null,
      pointId: null,
      view: null,
      area: null,
      japan: null,
    });
  });

  it("falls back to defaults for missing or invalid values", () => {
    expect(parseViewState("?from=abc&mode=fly")).toEqual({
      origin: null,
      mode: "walk",
      resortId: null,
      rank: DEFAULT_RANK,
      point: null,
      stops: [],
      originId: null,
      pointId: null,
      view: null,
      area: null,
      japan: null,
    });
  });

  it("opens an old ?mode=drive link on Walk, since the Drive mode is gone", () => {
    expect(parseViewState("?mode=drive").mode).toBe("walk");
  });

  it("rejects out-of-range coordinates", () => {
    expect(parseViewState("?from=95,137.8").origin).toBeNull();
  });
});

describe("serializeViewState", () => {
  it("rounds coordinates to 5 decimals (~1 m) and omits empty values", () => {
    expect(
      serializeViewState({
        origin: { lat: 36.6912345678, lng: 137.8712345678 },
        mode: "walk",
        resortId: null,
        rank: DEFAULT_RANK,
        point: null,
        stops: [],
        originId: null,
        pointId: null,
        view: null,
        area: null,
        japan: null,
      }),
    ).toBe("?from=36.69123%2C137.87123&mode=walk");
  });

  it("round-trips through parse", () => {
    const state: ViewState = {
      origin: { lat: 36.69, lng: 137.87 },
      mode: "walk" as const,
      resortId: "cortina",
      rank: DEFAULT_RANK,
      point: null,
      stops: [],
      originId: null,
      pointId: null,
      view: null,
      area: null,
      japan: null,
    };

    expect(parseViewState(serializeViewState(state))).toEqual(state);
  });
});

describe("rank options in the URL", () => {
  it("round-trips sort and filters", () => {
    const state: ViewState = {
      origin: { lat: 36.69, lng: 137.87 },
      mode: "walk" as const,
      resortId: null,
      rank: {
        sort: "snow_depth" as const,
        maxWalkMin: 20,
        nightSkiing: true,
        hvPass: false,
      },
      point: null,
      stops: [],
      originId: null,
      pointId: null,
      view: null,
      area: null,
      japan: null,
    };

    expect(parseViewState(serializeViewState(state))).toEqual(state);
  });

  it("defaults to new snow and no filters", () => {
    expect(parseViewState("?sort=best&maxWalk=-3").rank).toEqual({
      sort: "new_snow",
      maxWalkMin: null,
      nightSkiing: false,
      hvPass: false,
    });
  });

  it("drops the date of an old ?date= link: the panel has no Date to clear it", () => {
    const view = parseViewState("?mode=walk&date=2026-02-21");
    expect(view.rank).toEqual(DEFAULT_RANK);
    expect(serializeViewState(view)).not.toContain("date");
  });

  // the web offers new snow, depth, nearest and lifts open (Phase 2); a link with another
  // sort, such as the sizes offered before, opens on the default
  it.each([
    "terrain_size",
    "fresh_snow",
    "run_length",
    "crowd",
    "vertical",
  ])("opens an old ?sort=%s link on new snow", (sort) => {
    expect(parseViewState(`?sort=${sort}`).rank.sort).toBe("new_snow");
  });

  it("opens an old ?sort=price link on new snow, since price is hidden", () => {
    // price is left out of SORT_KEYS until every resort has a comparable
    // 2026–27 price; putting it back makes this parse return "price"
    expect(parseViewState("?sort=price").rank.sort).toBe("new_snow");
  });
});

describe("links from before ADR-0010", () => {
  it("ignores a restaurant or konbini destination and its category", () => {
    const view = parseViewState(
      "?from=36.69,137.87&mode=walk&cat=convenience&dest=poi%3Aosm%3Anode%2F123",
    );

    expect(view.resortId).toBeNull();
    expect(view.point).toBeNull();
    expect(serializeViewState(view)).toBe(
      "?from=36.69000%2C137.87000&mode=walk",
    );
  });

  it("still reads dest=resort:… next to an old cat=food", () => {
    expect(parseViewState("?dest=resort%3Ahappo-one&cat=food").resortId).toBe(
      "happo-one",
    );
  });
});

describe("point destinations (saved places: Go here)", () => {
  it("reads dest=pt:lat,lng and round-trips it", () => {
    const view = parseViewState(
      "?from=36.69,137.87&mode=walk&dest=pt%3A36.70001%2C137.85002",
    );
    expect(view.point).toEqual({ lat: 36.70001, lng: 137.85002 });
    expect(view.resortId).toBeNull();

    const search = serializeViewState({ ...view, point: view.point });
    expect(search).toContain("dest=pt%3A36.70001%2C137.85002");
    expect(parseViewState(search).point).toEqual(view.point);
  });

  it("ignores a malformed point", () => {
    expect(parseViewState("?dest=pt%3Anope").point).toBeNull();
  });
});

describe("place ids in route links", () => {
  const base: ViewState = {
    origin: { lat: 36.69568, lng: 137.86327 },
    mode: "walk",
    resortId: null,
    rank: DEFAULT_RANK,
    point: { lat: 36.70161, lng: 137.84674 },
    stops: [],
    originId: "stop-hakuba-station",
    pointId: "osm:node/4424584195",
    view: null,
    area: null,
    japan: null,
  };

  it("carries the start's and the destination's ids next to their coordinates", () => {
    const search = serializeViewState(base);
    expect(search).toContain("fromId=stop-hakuba-station");
    expect(search).toContain("destId=osm%3Anode%2F4424584195");
    expect(parseViewState(search)).toEqual(base);
  });

  it("still opens an old coordinate-only link", () => {
    const view = parseViewState(
      "?from=36.69568,137.86327&mode=walk&dest=pt:36.70161,137.84674",
    );
    expect(view.origin).toEqual(base.origin);
    expect(view.point).toEqual(base.point);
    expect([view.originId, view.pointId]).toEqual([null, null]);
  });

  it("ignores a malformed id, and an id with no coordinate to go with it", () => {
    expect(
      parseViewState("?from=36.7,137.8&fromId=<script>").originId,
    ).toBeNull();
    expect(parseViewState("?destId=goryu").pointId).toBeNull();
    expect(
      serializeViewState({ ...base, origin: null, point: null }),
    ).not.toMatch(/Id=/);
  });
});

describe("the map's mode (SPEC-hakuba-table T4)", () => {
  it("is in the link only when picked by hand, and survives the round trip", () => {
    const plain = parseViewState("?mode=walk");
    expect(plain.view).toBeNull();
    // nowhere to go yet: the app's own address stays bare (SPEC-hakuba-table T9)
    expect(serializeViewState(plain)).toBe("");
    expect(serializeViewState({ ...plain, mode: "bus" })).toBe("?mode=bus");
    for (const view of ["table", "field"] as const)
      expect(parseViewState(serializeViewState({ ...plain, view })).view).toBe(
        view,
      );
  });
  it("ignores a mode it doesn't know", () => {
    expect(parseViewState("?view=globe").view).toBeNull();
  });
});

describe("a resort outside the valley in the link", () => {
  it("is carried by its id, and anything else is ignored", () => {
    const state = parseViewState("?view=field&jp=niseko-united");
    expect(state.japan).toBe("niseko-united");
    expect(serializeViewState(state)).toBe("?view=field&jp=niseko-united");
    expect(parseViewState("?jp=<script>").japan).toBeNull();
  });
});

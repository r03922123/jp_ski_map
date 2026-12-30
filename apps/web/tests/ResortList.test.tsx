import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render as rtlRender,
  screen,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResortList } from "@/components/ResortList";
import { SortControls } from "@/components/SortControls";
import {
  type RankedResort,
  type ResortSkiDays,
  type ResortSnow,
  type SkiDay,
  skiDaysQuery,
} from "@/lib/api";
import { resortSnowQuery } from "@/lib/snow-contract";
import { DEFAULT_RANK } from "@/lib/url-state";
import { modelSnow, reportedSnow } from "./fixtures/snow";

// a wrapper (not a wrapped element), so rerender keeps the provider
const render = (
  ui: ReactElement,
  snow: ResortSnow[] = [modelSnow()],
  days: ResortSkiDays[] = [],
) => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(resortSnowQuery.queryKey, snow);
  client.setQueryData(skiDaysQuery.queryKey, days);
  return rtlRender(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
};

function ranked(overrides: Partial<RankedResort> = {}): RankedResort {
  return {
    resortId: "happo-one",
    name: "Hakuba Happo-One Snow Resort",
    rank: 1,
    sortValue: 368,
    walkS: 368,
    walkDistanceM: 2500,
    accessPointId: "happo-one-adam-gondola",
    factors: {
      walkTime: 368,
      newSnow: null,
      liftsOpen: null,
      snowDepth: 299,
      runs: 16,
      area: 220,
      runLength: 23300,
      vertical: 1071,
      price: null,
    },
    snow: null, // the card reads /api/snow/resorts, not the ranking's copy
    statsSource:
      "https://www.hakubavalley.com/en/ski_resort_info_en/ (checked 2026-10-29); dayTicketJpy: https://www.happo-one.jp/price/ (checked 2026-11-06)",
    website: "https://www.happo-one.jp/",
    ...overrides,
  };
}

const skiDay = (night: number | null, day: number | null): SkiDay => {
  const part = (snowCm: number | null) => ({
    start: "2026-01-11T16:00:00+09:00",
    end: "2026-01-12T06:00:00+09:00",
    snowCm,
    summitMinC: null,
    summitMaxC: null,
    source: snowCm === null ? null : "Open-Meteo model estimate",
    asOf: snowCm === null ? null : "2026-01-12T07:00:00+09:00",
    estimates:
      snowCm === null
        ? []
        : [
            {
              source: "Open-Meteo model estimate",
              snowCm,
              asOf: "2026-01-12T07:00:00+09:00",
            },
          ],
  });
  return {
    date: "2026-01-12",
    overnight: part(night),
    daytime: part(day),
    windMaxMs: null,
    flags: [],
  };
};

afterEach(() => void vi.useRealTimers());

describe("ResortList", () => {
  const cells = (root: ParentNode) =>
    Object.fromEntries(
      [...root.querySelectorAll("[data-cell]")].map((c) => [
        c.getAttribute("data-cell"),
        c.textContent,
      ]),
    );

  it("gives every resort the same four cells: new snow, three days, lifts and bus", () => {
    vi.setSystemTime("2026-01-11T15:00:00+09:00"); // before its first night
    const lifts = {
      open: 3,
      total: 19,
      asOf: "2026-01-12T07:00:00+09:00",
      source: "Reported by the resort (hakubavalley.com)",
    };
    render(
      <ResortList
        resorts={[ranked()]}
        selectedId={null}
        onSelect={vi.fn()}
        rides={new Map([["happo-one", 720]])}
      />,
      [reportedSnow({ lifts })],
      [
        {
          resortId: "happo-one",
          hours: [],
          hoursSource: null,
          hoursAsOf: null,
          days: [skiDay(14, 6), skiDay(0, null), skiDay(null, null)],
        },
      ],
    );

    const item = screen.getByRole("button", { name: /Happo-One/ });
    expect(item).toHaveTextContent(/^1Happo-One~ 6 min walk/);
    expect(cells(item)).toEqual({
      "new-snow": "New snow, 24 h 46 cm est.",
      // a night with no day known is unknown, not the night alone
      days: "next three ski days 20, —, — cm——",
      lifts: "Lifts 3/19",
      bus: "Bus 12 min",
    });
  });

  it("shows — in every cell nothing is known for, never 0", () => {
    render(
      <ResortList resorts={[ranked()]} selectedId={null} onSelect={vi.fn()} />,
      [],
    );

    const known = cells(screen.getByRole("button", { name: /Happo-One/ }));
    for (const cell of Object.values(known)) {
      expect(cell).toContain("—");
      expect(cell).not.toMatch(/ 0/);
    }
  });

  it("sorted by depth, says each depth and whether it was reported", () => {
    const depth = (snow: ResortSnow) => {
      const { unmount } = render(
        <ResortList
          resorts={[ranked()]}
          selectedId={null}
          onSelect={vi.fn()}
          sort="snow_depth"
        />,
        [snow],
      );
      const text = screen.getByRole("button", { name: /Happo/ }).textContent;
      unmount();
      return text;
    };
    expect(depth(reportedSnow())).toContain("70 cm reported");
    expect(depth(modelSnow())).toContain("299 cm est.");
  });

  it("names where the numbers come from, and when", () => {
    render(
      <ResortList resorts={[ranked()]} selectedId={null} onSelect={vi.fn()} />,
    );
    expect(document.querySelector("[data-source-kind]")).toHaveTextContent(
      /^Model estimate · Open-Meteo · .*07:00$/,
    );
  });

  it("dates each column from its oldest value to its newest, and each resort by its own", () => {
    const lifts = (hour: string) => ({
      open: 3,
      total: 19,
      asOf: `2026-01-12T${hour}:00+09:00`,
      source: "Reported by the resort (hakubavalley.com)",
    });
    render(
      <ResortList
        resorts={[ranked(), ranked({ resortId: "goryu", rank: 2 })]}
        selectedId={null}
        onSelect={vi.fn()}
      />,
      [
        reportedSnow({ lifts: lifts("09:30") }),
        reportedSnow({ resortId: "goryu", lifts: lifts("06:00") }),
      ],
    );
    const line = screen.getByText("Lifts:").parentElement;
    expect(line).toHaveTextContent(/06:00–(12 Jan )?09:30$|06:00–.*09:30$/);
  });

  it("compares every resort's three days on one forecast, never one resort on each", () => {
    vi.setSystemTime("2026-01-11T15:00:00+09:00");
    const asOf = "2026-01-12T07:00:00+09:00";
    // one day, each forecast's cm; null = that forecast doesn't cover it
    const day = (cm: Record<string, number | null>): SkiDay => {
      const part = (snowCm: Record<string, number | null>) => {
        const estimates = Object.entries(snowCm).flatMap(([source, v]) =>
          v === null ? [] : [{ source, snowCm: v, asOf }],
        );
        return {
          ...skiDay(null, null).overnight,
          snowCm: estimates[0]?.snowCm ?? null,
          source: estimates[0]?.source ?? null,
          asOf: estimates[0] ? asOf : null,
          estimates,
        };
      };
      return { ...skiDay(null, null), overnight: part(cm), daytime: part(cm) };
    };
    const A = "Open-Meteo model estimate";
    const B = "Weathernews forecast";
    const row = (
      resortId: string,
      columns: Record<string, (number | null)[]>,
    ) =>
      ({
        resortId,
        hours: [],
        hoursSource: null,
        hoursAsOf: null,
        days: [0, 1, 2].map((i) =>
          day(
            Object.fromEntries(
              Object.entries(columns).map(([s, c]) => [s, c[i]]),
            ),
          ),
        ),
      }) as ResortSkiDays;
    render(
      <ResortList
        resorts={[ranked(), ranked({ resortId: "goryu", rank: 2 })]}
        selectedId={null}
        onSelect={vi.fn()}
      />,
      [reportedSnow(), reportedSnow({ resortId: "goryu" })],
      [
        // the first resort has both forecasts, and A covers it best
        row("happo-one", { [A]: [1, 1, 1], [B]: [2, 2, null] }),
        // the second has only B
        row("goryu", { [B]: [3, 3, 3] }),
      ],
    );
    const sources = [...document.querySelectorAll("[data-source-kind]")]
      .map((e) => e.parentElement?.textContent ?? "")
      .filter((t) => t.startsWith("3 days:"));
    expect(sources).toHaveLength(1);
    // the forecast that covers the list best, for every row; a day it lacks is —
    const days = [...document.querySelectorAll('[data-cell="days"] .sr-only')];
    expect(days.map((d) => d.textContent)).toEqual([
      "next three ski days 4, 4, — cm",
      "next three ski days 6, 6, 6 cm",
    ]);
  });

  it("opens a resort's page from the row's own button", () => {
    const onOpen = vi.fn();
    render(
      <ResortList
        resorts={[ranked()]}
        selectedId={null}
        onSelect={vi.fn()}
        onOpen={onOpen}
      />,
    );
    const open = screen.getByRole("button", { name: "Full report" });
    expect(open).toHaveAccessibleDescription("Happo-One");
    fireEvent.click(open);
    expect(onOpen).toHaveBeenCalledWith("happo-one");
  });

  it("selects a resort", () => {
    const onSelect = vi.fn();
    render(
      <ResortList resorts={[ranked()]} selectedId={null} onSelect={onSelect} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Happo-One/ }));

    expect(onSelect).toHaveBeenCalledWith(
      "happo-one",
      "happo-one-adam-gondola",
    );
  });

  // T3 (docs/ux/google-maps-workflows.md): re-sorting or a new date must not hide the
  // selection. Reviews of #116: a new start reorders the list too and must not scroll it, and
  // a re-sort that keeps the order must not leave a scroll waiting for the next reorder
  describe("brings the selected resort into view after the user re-sorts", () => {
    const original = Element.prototype.scrollIntoView;
    const scroll = vi.fn();
    beforeEach(() => {
      scroll.mockClear();
      Element.prototype.scrollIntoView = scroll;
    });
    afterEach(() => {
      Element.prototype.scrollIntoView = original;
    });
    const a = ranked();
    const b = ranked({ resortId: "goryu", name: "Goryu", rank: 2 });
    const list = (order: RankedResort[], key: string, fetching: boolean) => (
      <ResortList
        resorts={order}
        selectedId="goryu"
        onSelect={vi.fn()}
        scrollKey={key}
        fetching={fetching}
      />
    );

    it("once the ranking for the new options has loaded", () => {
      const view = render(list([a, b], "walk", false));
      view.rerender(list([a, b], "snow", true));
      expect(scroll).not.toHaveBeenCalled();
      view.rerender(list([b, a], "snow", false));
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
      expect(scroll.mock.contexts[0]).toBe(
        screen.getByRole("button", { name: /Goryu/ }),
      );
    });

    it("not for a new start, nor later after a re-sort that kept the order", () => {
      const view = render(list([a, b], "walk", false));
      view.rerender(list([b, a], "walk", false)); // a new start
      expect(scroll).not.toHaveBeenCalled();
      view.rerender(list([b, a], "date", true)); // a new date, same order
      view.rerender(list([b, a], "date", false));
      scroll.mockClear();
      view.rerender(list([a, b], "date", true)); // then a new start
      view.rerender(list([a, b], "date", false));
      expect(scroll).not.toHaveBeenCalled();
    });
  });

  it("marks unreachable resorts instead of showing an ETA", () => {
    render(
      <ResortList
        resorts={[ranked({ walkS: null, sortValue: null })]}
        selectedId={null}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText("no route")).toBeInTheDocument();
  });
});

describe("SortControls", () => {
  // a date only a link could set had no way to be cleared
  it("has no Date input", () => {
    render(<SortControls value={DEFAULT_RANK} onChange={vi.fn()} />);

    expect(screen.queryByLabelText("Date")).toBeNull();
  });

  it("sorts by new snow, depth, nearest or lifts open", () => {
    render(<SortControls value={DEFAULT_RANK} onChange={vi.fn()} />);

    expect(
      within(screen.getByLabelText("Sort by"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["New snow, 24 h", "Snow depth", "Nearest", "Lifts open"]);
  });

  it("changes the sort key", () => {
    const onChange = vi.fn();
    render(
      <SortControls
        value={{
          sort: "walk_time",
          maxWalkMin: null,
          nightSkiing: false,
          hvPass: false,
        }}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByLabelText("Sort by"), {
      target: { value: "lifts_open" },
    });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "lifts_open" }),
    );
  });

  it("sets a maximum walk time", () => {
    const onChange = vi.fn();
    render(
      <SortControls
        value={{
          sort: "walk_time",
          maxWalkMin: null,
          nightSkiing: false,
          hvPass: false,
        }}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByLabelText("Max walk"), {
      target: { value: "15" },
    });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ maxWalkMin: 15 }),
    );
  });
});

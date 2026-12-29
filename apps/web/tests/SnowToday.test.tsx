import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SnowToday } from "@/components/SnowToday";
import type { Resort } from "@/lib/api";
import { savedStore, toggleInList } from "@/lib/saved-places";
import { modelSnow, reportedSnow } from "./fixtures/snow";

const resort = (id: string) =>
  ({ id, name: { en: id, ja: id } }) as unknown as Resort;
const lifts = (open: number) => ({
  open,
  total: 9,
  asOf: new Date().toISOString(),
  source: "Reported by the resort (hakubavalley.com)",
});
const now = new Date().toISOString();
const ANSWERS: Record<string, unknown> = {
  "/api/weather": {
    asOf: now,
    radar: null,
    resorts: [{ resortId: "deep-closed", isOpen: false }],
  },
  "/api/snow/resorts": [
    reportedSnow({ resortId: "thin", reportedDepthCm: 20, asOf: now }),
    reportedSnow({ resortId: "deep-closed", reportedDepthCm: 300, asOf: now }),
    reportedSnow({
      resortId: "no-lifts",
      reportedDepthCm: 200,
      lifts: lifts(0),
      asOf: now,
    }),
    // the model has a depth: never shown as if a resort had reported it
    modelSnow({ resortId: "no-report", newSnowCm: 0 }),
    reportedSnow({
      resortId: "deep",
      reportedDepthCm: 115,
      newSnowCm: 12,
      newSnowSource: "Reported by the resort (hakubavalley.com)",
      newSnowAsOf: "2026-01-12T06:05:00+09:00",
      lifts: lifts(3),
      asOf: "2026-01-12T06:05:00+09:00",
    }),
  ],
};

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = String(url).split("?")[0];
      return new Response(JSON.stringify(ANSWERS[path] ?? {}), {
        status: path in ANSWERS ? 200 : 404,
      });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const show = async (onSelect = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SnowToday
        resorts={["thin", "deep-closed", "no-lifts", "no-report", "deep"].map(
          resort,
        )}
        rides={new Map([["deep", 23 * 60]])}
        onSelect={onSelect}
      />
    </QueryClientProvider>,
  );
  await screen.findByText("Closed");
  await screen.findByText("115");
  return screen.getAllByRole("listitem");
};

it("puts the deepest first, and where nobody can ski last", async () => {
  const rows = await show();
  expect(rows.map((r) => r.dataset.snowRow)).toEqual([
    "deep",
    "thin",
    "no-report",
    "deep-closed",
    "no-lifts",
  ]);
  expect(rows[3]).toHaveTextContent("Closed");
  expect(rows[4]).toHaveTextContent("0/9");
});

it("shows the label's depth, new snow, lifts and the ride", async () => {
  const rows = await show();
  expect(rows[0]).toHaveTextContent(
    /New snow, earlier report 12 cm.*115 cm.*3\/9.*23 min/,
  );
  expect(rows[2].querySelector("[data-depth]")).toHaveTextContent("—");
});

it("tells a reported new snow from a model's in the same column", async () => {
  const rows = await show();
  const cell = (i: number) => rows[i].querySelector("[data-cell=new-snow]");
  expect(cell(0)?.querySelector("[data-new-snow=reported]")).not.toBeNull();
  expect(cell(0)).not.toHaveTextContent("est.");
  expect(cell(1)).toHaveTextContent("New snow, 24 h 46 cm est.");
  expect(screen.getByText(/weather model's estimate/)).toBeInTheDocument();
});

it("gives each resort the time of its own report", async () => {
  const rows = await show();
  expect(rows[0].querySelector("time")).toHaveAttribute(
    "datetime",
    "2026-01-12T06:05:00+09:00",
  );
  expect(rows[1].querySelector("time")).toHaveAttribute("datetime", now);
});

it("marks a whole row over 90 minutes old, with a clock at its time", async () => {
  const [old, fresh] = await show();
  const marked = (row: HTMLElement) =>
    ["[data-cell=new-snow]", "[data-depth]", "[data-cell=lifts]"].map((c) =>
      row.querySelector(c)?.hasAttribute("data-stale"),
    );
  expect(marked(old)).toEqual([true, true, true]);
  expect(marked(fresh)).toEqual([false, false, false]);
  expect(within(old).getByLabelText("Older than 90 minutes")).toBeVisible();
  expect(within(fresh).queryByLabelText("Older than 90 minutes")).toBeNull();
});

it("gives each reported row its source", async () => {
  const rows = await show();
  const source = (i: number) =>
    rows[i].querySelector("[data-row-source]")?.textContent;
  expect(source(0)).toBe("hakubavalley.com");
  expect(source(2)).toBeUndefined(); // no report
});

// 2026-12-28: Norikura read "Closed" from an answer kept since before it opened
it("does not call a resort closed from a weather answer over 90 minutes old", async () => {
  const weather = ANSWERS["/api/weather"] as { asOf: string };
  const at = weather.asOf;
  weather.asOf = new Date(Date.now() - 91 * 60_000).toISOString();
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SnowToday
          resorts={["deep", "deep-closed"].map(resort)}
          rides={new Map()}
          onSelect={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByText("300");
    await waitFor(() =>
      expect(
        document
          .querySelector("[data-snow-row]")
          ?.getAttribute("data-snow-row"),
      ).toBe("deep-closed"),
    );
    expect(screen.queryByText("Closed")).toBeNull();
  } finally {
    weather.asOf = at;
  }
});

it("dims a depth over 90 minutes old, and opens the tapped resort", async () => {
  const onSelect = vi.fn();
  const rows = await show(onSelect);
  expect(rows[0].querySelector("[data-depth]")).toHaveAttribute("data-stale");
  expect(rows[1].querySelector("[data-depth]")).not.toHaveAttribute(
    "data-stale",
  );
  fireEvent.click(within(rows[0]).getByRole("button"));
  expect(onSelect).toHaveBeenCalledWith("deep");
});

// physical test, 2026-12-26: "—" stood for "not here yet" and for "nobody reports it" alike
it("shows that values are on their way, and keeps the dash for what isn't reported", async () => {
  let answer = () => {};
  const held = new Promise<void>((done) => {
    answer = done;
  });
  const real = fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).includes("/api/snow/resorts")) await held;
      return real(url);
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SnowToday
        resorts={["deep", "no-report"].map(resort)}
        rides={new Map()}
        onSelect={vi.fn()}
      />
    </QueryClientProvider>,
  );
  const row = (id: string) =>
    document.querySelector(`[data-snow-row=${id}]`) as HTMLElement;
  // new snow, depth and lifts; the ride has its answer: none
  expect(row("deep").querySelectorAll("[data-waiting-value]")).toHaveLength(3);
  expect(within(row("deep")).getAllByText("Loading…")).toHaveLength(3);
  expect(within(row("deep")).getAllByText("—")).toHaveLength(1);

  answer();
  expect(await screen.findByText("115")).toBeInTheDocument();
  expect(document.querySelector("[data-waiting-value]")).toBeNull();
  expect(within(row("no-report")).getAllByText("—").length).toBeGreaterThan(1);
});

it("moves Starred resorts first while preserving closures and the other rows", async () => {
  try {
    for (const id of ["thin", "deep-closed", "no-report"])
      savedStore.update((state) =>
        toggleInList(
          state,
          { id, kind: "resort", name: id, coord: { lat: 36.7, lng: 137.8 } },
          id === "no-report" ? "favorites" : "starred",
        ),
      );
    const rows = await show();
    expect(rows.map((r) => r.dataset.snowRow)).toEqual([
      "thin",
      "deep-closed",
      "deep",
      "no-report",
      "no-lifts",
    ]);
    expect(rows[1]).toHaveTextContent("Closed");
    expect(rows[0].querySelector("[data-starred-resort]")).toBeTruthy();
  } finally {
    savedStore.reset();
  }
});

import { readFileSync } from "node:fs";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CategoryChips, SearchBox } from "@/components/SearchBox";
import type { SearchCategory, Suggestion } from "@/lib/api";
import * as api from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { ja } from "@/lib/i18n/ja";
import { loadRecent, RECENT_KEY, rememberRecent } from "@/lib/recent-searches";
import { savedStore, setHotel, toggleInList } from "@/lib/saved-places";
import { useDebouncedValue } from "@/lib/use-debounced-value";

const hotelHakuba: Suggestion = {
  id: "osm:node/6312753047",
  kind: "lodging",
  name: "Hotel Hakuba",
  nameJa: "ホテル白馬",
  coord: { lat: 36.697108, lng: 137.8539256 },
  detail: "Hotel",
  match: [0, 5],
  source: "index",
};
const tokyuStop: Suggestion = {
  id: "stop-hakuba-tokyu-hotel",
  kind: "stop",
  name: "Hakuba Tokyu Hotel",
  nameJa: "白馬東急ホテル",
  coord: { lat: 36.7, lng: 137.84 },
  detail: "Bus stop",
  match: [7, 10],
  source: "index",
};
const NEAR = { lat: 36.7, lng: 137.86 };

describe("useDebouncedValue", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("only publishes the value after it has been stable for the delay", () => {
    const { result, rerender } = renderHook(
      ({ v }) => useDebouncedValue(v, 150),
      { initialProps: { v: "a" } },
    );
    rerender({ v: "ab" });
    expect(result.current).toBe("a");
    act(() => vi.advanceTimersByTime(150));
    expect(result.current).toBe("ab");
  });
});

describe("recent searches", () => {
  beforeEach(() => localStorage.clear());

  it("remembers the last five picks, most recent first, without duplicates", () => {
    rememberRecent(hotelHakuba);
    rememberRecent(tokyuStop);
    rememberRecent(hotelHakuba);

    expect(loadRecent().map((s) => s.name)).toEqual([
      "Hotel Hakuba",
      "Hakuba Tokyu Hotel",
    ]);
    expect(JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")).toHaveLength(
      2,
    );
  });

  it("drops a restaurant or konbini picked before ADR-0010", () => {
    const old = { ...hotelHakuba, id: "poi:1", kind: "food" };
    localStorage.setItem(RECENT_KEY, JSON.stringify([old, tokyuStop]));
    expect(loadRecent()).toEqual([tokyuStop]);
  });

  it("survives unreadable storage", () => {
    localStorage.setItem(RECENT_KEY, "{not json");
    expect(loadRecent()).toEqual([]);
  });
});

describe("SearchBox", () => {
  beforeEach(() => {
    localStorage.clear();
    savedStore.reset();
  });
  afterEach(() => vi.restoreAllMocks());

  function renderBox(label?: string) {
    const onSelect = vi.fn();
    const onClear = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchBox
          onSelect={onSelect}
          onClear={onClear}
          near={NEAR}
          label={label}
        />
      </QueryClientProvider>,
    );
    return {
      onSelect,
      onClear,
      input: screen.getByRole("combobox", { name: /search/i }),
    };
  }

  it("leaves place names to the visitor and can undo a keyboard replacement", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    const { input, onSelect } = renderBox();
    expect(input).toHaveAttribute("autocorrect", "off");
    expect(input).toHaveAttribute("autocapitalize", "none");
    expect(input).toHaveAttribute("spellcheck", "false");
    fireEvent.input(input, { target: { value: "cortin" } });
    fireEvent.input(input, {
      inputType: "insertReplacementText",
      target: { value: "Certain" },
    });
    fireEvent.click(await screen.findByRole("button", { name: /cortin/ }));
    expect(input).toHaveValue("cortin");
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /cortin/ })).toBeNull();
  });

  it("suggests once for a burst of typing, biased to the map centre", async () => {
    const suggest = vi
      .spyOn(api, "fetchSuggestions")
      .mockResolvedValue([hotelHakuba, tokyuStop]);
    const { input } = renderBox();

    for (const text of ["H", "Ho", "Hot", "Hotel", "Hotel Hakuba"]) {
      fireEvent.change(input, { target: { value: text } });
    }

    expect(
      await screen.findByRole("option", { name: /hotel hakuba/i }),
    ).toBeInTheDocument();
    expect(suggest).toHaveBeenCalledTimes(1);
    expect(suggest).toHaveBeenCalledWith("Hotel Hakuba", NEAR);
  });

  it("shows an icon per kind, bolds the matched text and the detail line", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([
      hotelHakuba,
      tokyuStop,
    ]);
    const { input } = renderBox();

    fireEvent.change(input, { target: { value: "Hotel" } });
    const options = await screen.findAllByRole("option");

    expect(options[0]).toHaveTextContent("🏨");
    expect(
      within(options[0]).getByText("Hotel", { selector: "b" }),
    ).toBeInTheDocument();
    expect(options[0]).toHaveTextContent("ホテル白馬");
    expect(options[1]).toHaveTextContent("🚏");
    expect(
      within(options[1]).getByText("Tok", { selector: "b" }),
    ).toBeInTheDocument();
    expect(options[1]).toHaveTextContent("Bus stop");
  });

  it("Enter picks the top suggestion and remembers it", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([
      hotelHakuba,
      tokyuStop,
    ]);
    const { input, onSelect } = renderBox();

    fireEvent.change(input, { target: { value: "Hotel" } });
    await screen.findAllByRole("option");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledWith(hotelHakuba);
    expect(loadRecent()[0].id).toBe(hotelHakuba.id);
  });

  // Live iPhone QA (2026-11-02): the rows keep the input focused while pressed (so the
  // tap lands), which left the phone keyboard up over the results after a pick. On a
  // touch screen a pick lets go of the box, as in Google Maps; a desktop keeps focus.
  function pointer(coarse: boolean) {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (q: string) =>
        ({
          matches: coarse && q.includes("coarse"),
          media: q,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
  }

  it("touch: picking a suggestion closes the keyboard (the box lets go of focus)", async () => {
    if (!window.matchMedia) window.matchMedia = (() => ({})) as never;
    pointer(true);
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input, onSelect } = renderBox();
    input.focus();
    fireEvent.change(input, { target: { value: "Hotel" } });
    const [row] = await screen.findAllByRole("option");
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledWith(hotelHakuba);
    expect(input).not.toHaveFocus();
  });

  it("desktop: picking a suggestion keeps focus in the box (keyboard users)", async () => {
    if (!window.matchMedia) window.matchMedia = (() => ({})) as never;
    pointer(false);
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input } = renderBox();
    input.focus();
    fireEvent.change(input, { target: { value: "Hotel" } });
    const [row] = await screen.findAllByRole("option");
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    expect(input).toHaveFocus();
  });

  it("selects with arrow keys and Enter", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([
      hotelHakuba,
      tokyuStop,
    ]);
    const { input, onSelect } = renderBox();

    fireEvent.change(input, { target: { value: "Hakuba" } });
    await screen.findAllByRole("option");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledWith(tokyuStop);
  });

  it("offers recent picks when the empty box is focused", async () => {
    rememberRecent(tokyuStop);
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    const { input, onSelect } = renderBox();

    fireEvent.focus(input);
    const recent = await screen.findByRole("listbox", { name: /recent/i });
    fireEvent.click(within(recent).getByRole("option", { name: /tokyu/i }));

    expect(onSelect).toHaveBeenCalledWith(tokyuStop);
  });

  // owner's report 2026-11-23: a map press left the Recent list open over the panel
  it("leaving the box closes its list; a press anywhere in the list keeps focus", async () => {
    rememberRecent(tokyuStop);
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    const { input } = renderBox();

    fireEvent.focus(input);
    await screen.findByRole("listbox", { name: /recent/i });
    // false: default prevented, so the heading (not only a row) never blurs the box
    expect(fireEvent.mouseDown(screen.getByText("Recent"))).toBe(false);
    fireEvent.blur(input);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("suggests a Google Maps link or tapping the map when nothing matches", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    const { input } = renderBox();

    fireEvent.change(input, { target: { value: "Courtyard Hakuba" } });

    expect(
      await screen.findByText(
        /paste an address, google maps link, or tap the map/i,
      ),
    ).toBeInTheDocument();
  });

  it("on a phone, no matches suggests a long-press on the map", async () => {
    window.matchMedia = ((query: string) => ({
      matches: query === "(pointer: coarse)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    const { input } = renderBox();
    fireEvent.change(input, { target: { value: "Courtyard Hakuba" } });
    expect(
      await screen.findByText(
        /paste an address, google maps link, or long-press the map/i,
      ),
    ).toBeInTheDocument();
  });

  it("shows an error but keeps working when search is down", async () => {
    vi.spyOn(api, "fetchSuggestions").mockRejectedValue(
      new api.ApiError("upstream_unavailable", 502),
    );
    const { input } = renderBox();

    fireEvent.change(input, { target: { value: "Hotel" } });

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        /search is unavailable/i,
      ),
    );
  });

  it("asks once more when the API was sparing Photon (503)", async () => {
    const fetch = vi
      .spyOn(api, "fetchSuggestions")
      .mockRejectedValueOnce(new api.ApiError("upstream_busy", 503))
      .mockResolvedValue([hotelHakuba]);
    const { input } = renderBox();

    fireEvent.change(input, { target: { value: "Hotel" } });

    expect(
      await screen.findByRole("option", {}, { timeout: 4000 }),
    ).toHaveTextContent("Hotel Hakuba");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the text and the starting point with the ✕ button", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input, onClear } = renderBox();
    expect(
      screen.queryByRole("button", { name: /clear starting point/i }),
    ).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "Hotel Hakuba" } });
    fireEvent.click(
      screen.getByRole("button", { name: /clear starting point/i }),
    );

    expect(input).toHaveValue("");
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("puts saved places first, marked with a star, without duplicating them", async () => {
    savedStore.update((st) =>
      toggleInList(st, { ...tokyuStop, kind: "stop" }, "starred"),
    );
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([
      hotelHakuba,
      tokyuStop,
    ]);
    const { input, onSelect } = renderBox();

    fireEvent.change(input, { target: { value: "Hakuba" } });
    await screen.findByRole("option", { name: /hotel hakuba/i });
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining("Hakuba Tokyu Hotel"),
      expect.stringContaining("Hotel Hakuba"),
    ]);
    expect(options[0]).toHaveTextContent("★");
    expect(options[0]).toHaveTextContent("Starred");

    fireEvent.click(options[0]);
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: tokyuStop.id, kind: "stop" }),
    );
  });

  it("offers My hotel and saved places above recents on focus", async () => {
    savedStore.update((st) =>
      setHotel(st, { ...hotelHakuba, kind: "lodging" }),
    );
    rememberRecent(tokyuStop);
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    const { input } = renderBox();

    fireEvent.focus(input);
    const list = await screen.findByRole("listbox", {
      name: /saved and recent/i,
    });
    const options = within(list).getAllByRole("option");
    expect(options[0]).toHaveTextContent("Hotel Hakuba");
    expect(options[0]).toHaveTextContent("My hotel");
    expect(options[1]).toHaveTextContent("Hakuba Tokyu Hotel");
  });

  it("shows text the app sets, such as My hotel on start", () => {
    const { input } = renderBox("My hotel · Hotel Hakuba");
    expect(input).toHaveValue("My hotel · Hotel Hakuba");
  });

  // T2 (docs/ux/google-maps-workflows.md): an explicit loading state, not an empty gap
  it("says it is searching while the first results load", async () => {
    let resolve: (v: Suggestion[]) => void = () => {};
    vi.spyOn(api, "fetchSuggestions").mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const { input } = renderBox();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "hotel" } });
    expect(
      await screen.findByRole("status", { name: "" }, { timeout: 2000 }),
    ).toHaveTextContent(/Searching/);
    await act(async () => resolve([hotelHakuba]));
    expect(
      await screen.findByRole("option", { name: /Hotel Hakuba/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Searching/)).toBeNull();
  });

  // Phase 1.5: "happo" rows stayed up, and Enter picked one, while "cortina" was loading
  it("drops the old rows as soon as the text changes, and Enter can't pick one", async () => {
    let resolve: (v: Suggestion[]) => void = () => {};
    vi.spyOn(api, "fetchSuggestions").mockImplementation((q) =>
      q === "hotel"
        ? Promise.resolve([hotelHakuba])
        : new Promise((r) => {
            resolve = r;
          }),
    );
    const { input, onSelect } = renderBox();
    fireEvent.change(input, { target: { value: "hotel" } });
    await screen.findByRole("option", { name: /Hotel Hakuba/ });

    fireEvent.change(input, { target: { value: "tokyu" } });
    // before the debounce ends …
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/Searching/);
    // … and while the new request is out
    await waitFor(() =>
      expect(api.fetchSuggestions).toHaveBeenCalledWith("tokyu", NEAR),
    );
    expect(screen.queryByRole("option")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();

    await act(async () => resolve([tokyuStop]));
    expect(await screen.findByRole("option")).toHaveTextContent("Tokyu");
  });

  it("keeps the rows when only the map centre moved", async () => {
    vi.spyOn(api, "fetchSuggestions").mockImplementation((_q, near) =>
      near === NEAR ? Promise.resolve([hotelHakuba]) : new Promise(() => {}),
    );
    const client = new QueryClient();
    const box = (near: typeof NEAR) => (
      <QueryClientProvider client={client}>
        <SearchBox onSelect={() => {}} near={near} />
      </QueryClientProvider>
    );
    const { rerender } = render(box(NEAR));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "hotel" },
    });
    await screen.findByRole("option", { name: /Hotel Hakuba/ });
    rerender(box({ lat: 36.8, lng: 137.9 }));
    expect(
      screen.getByRole("option", { name: /Hotel Hakuba/ }),
    ).toBeInTheDocument();
  });

  it("a name that comes late doesn't replace what is being typed", () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    const client = new QueryClient();
    const box = (label?: string) => (
      <QueryClientProvider client={client}>
        <SearchBox onSelect={() => {}} near={NEAR} label={label} />
      </QueryClientProvider>
    );
    const { rerender } = render(box());
    const input = screen.getByRole("combobox");
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "Hotel Grace" } });
    rerender(box("Hakuba Tokyu Hotel"));
    expect(input).toHaveValue("Hotel Grace");

    // with nobody in the box, the app's name goes in
    act(() => input.blur());
    rerender(box("Hotel Hakuba"));
    expect(input).toHaveValue("Hotel Hakuba");
  });

  it("names each kind of place in Japanese", async () => {
    localStorage.setItem("hakuba:locale", "ja");
    const cafe = {
      ...tokyuStop,
      id: "osm:node/1",
      kind: "place" as const,
      name: "Lion",
      detail: "Café · 120 m",
    };
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([
      hotelHakuba,
      tokyuStop,
      cafe,
    ]);
    render(
      <I18nProvider>
        <QueryClientProvider client={new QueryClient()}>
          <SearchBox onSelect={() => {}} near={NEAR} />
        </QueryClientProvider>
      </I18nProvider>,
    );
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "h" } });
    const rows = await screen.findAllByRole("option");
    expect(rows[0]).toHaveTextContent("ホテル");
    expect(rows[0]).not.toHaveTextContent(/Hotel$/);
    expect(rows[1]).toHaveTextContent(/バス停$/);
    expect(rows[2]).toHaveTextContent(/カフェ · 120 m$/);
  });

  it("names My hotel and the built-in lists in Japanese", async () => {
    localStorage.setItem("hakuba:locale", "ja");
    savedStore.update((st) =>
      toggleInList(
        setHotel(st, { ...hotelHakuba, kind: "lodging" }),
        { ...hotelHakuba, kind: "lodging" },
        "starred",
      ),
    );
    render(
      <I18nProvider>
        <QueryClientProvider client={new QueryClient()}>
          <SearchBox onSelect={() => {}} near={NEAR} />
        </QueryClientProvider>
      </I18nProvider>,
    );
    fireEvent.focus(screen.getByRole("combobox"));
    const row = await screen.findByRole("option");
    expect(row).toHaveTextContent(`${ja.chipMyHotel} · スター付き`);
    expect(row).toHaveTextContent("🏨");
  });

  it("offline, says search is unavailable instead of showing nothing", async () => {
    onlineManager.setOnline(false);
    try {
      const { input } = renderBox();
      fireEvent.change(input, { target: { value: "Hotel" } });
      expect(await screen.findByRole("alert")).toBeInTheDocument();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  // T2: a Back action leaves the search surface without changing the trip
  it("Back closes the suggestions and puts the committed text back", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input, onSelect } = renderBox("Dropped pin");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "hot" } });
    await screen.findByRole("option", { name: /Hotel Hakuba/ });
    // review of #115: out of the Tab order (Escape is the keyboard path), so tabbing past
    // the box never lands on a button that vanishes
    expect(screen.getByRole("button", { name: "Back" })).toHaveAttribute(
      "tabindex",
      "-1",
    );
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input).toHaveValue("Dropped pin");
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });
});

// BC-T1 (docs/ux/behaviour-cards.md): in Google's destination field typing is a draft; the
// trip changes only on a pick. Our To box adds: leaving without a pick puts the current
// name back, so the box never disagrees with the map (SPEC-web-app v1.8 rule 1).
describe("SearchBox draft rule (restoreOnBlur)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  function renderToBox(label: string | null, restoreOnBlur = true) {
    const onSelect = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchBox
          onSelect={onSelect}
          near={NEAR}
          label={label}
          ariaLabel="To"
          restoreOnBlur={restoreOnBlur}
        />
      </QueryClientProvider>,
    );
    return { onSelect, input: screen.getByRole("combobox", { name: "To" }) };
  }

  it("leaving the box without a pick puts the current name back and closes the list", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input, onSelect } = renderToBox("Happo-One");
    input.focus();
    fireEvent.change(input, { target: { value: "Hotel" } });
    await screen.findAllByRole("option");
    fireEvent.blur(input);
    expect(input).toHaveValue("Happo-One");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Escape without a pick puts the current name back and closes the list", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input } = renderToBox("Happo-One");
    input.focus();
    fireEvent.change(input, { target: { value: "Hotel" } });
    await screen.findAllByRole("option");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("Happo-One");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("a pick is not undone: the box shows the chosen place", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input, onSelect } = renderToBox("Happo-One");
    input.focus();
    fireEvent.change(input, { target: { value: "Hotel" } });
    const [row] = await screen.findAllByRole("option");
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    fireEvent.blur(input);
    expect(onSelect).toHaveBeenCalledWith(hotelHakuba);
    expect(input).toHaveValue("Hotel Hakuba");
  });

  it("an empty To box (no destination) is empty again after leaving it", () => {
    const { input } = renderToBox(null);
    input.focus();
    fireEvent.change(input, { target: { value: "Cort" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("");
  });

  it("without the rule (the From box) typed text stays on blur, as today", () => {
    const { input } = renderToBox("Hotel Hakuba", false);
    input.focus();
    fireEvent.change(input, { target: { value: "Tokyu" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("Tokyu");
  });
});

describe("SearchBox draft rule and ✕", () => {
  afterEach(() => vi.restoreAllMocks());

  it("after ✕ a blur keeps the box empty (the cleared name doesn't come back)", () => {
    const onClear = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchBox
          onSelect={vi.fn()}
          onClear={onClear}
          near={NEAR}
          label="Happo-One"
          ariaLabel="To"
          clearLabel="Remove destination"
          restoreOnBlur
        />
      </QueryClientProvider>,
    );
    const input = screen.getByRole("combobox", { name: "To" });
    input.focus();
    fireEvent.click(screen.getByRole("button", { name: "Remove destination" }));
    fireEvent.blur(input);
    expect(onClear).toHaveBeenCalled();
    expect(input).toHaveValue("");
  });
});

// Found by the resilience journey (suggest → wrongShape crashed on load): the To box
// showed the destination's name and searched for it with nobody typing. Only typed text
// is a query; text the app puts in the box (a label, a pick) is not.
describe("SearchBox searches only what was typed", () => {
  afterEach(() => vi.restoreAllMocks());

  it("a label the app sets (the destination, My hotel) sends no search", async () => {
    const suggest = vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchBox
          onSelect={vi.fn()}
          near={NEAR}
          label="Hakuba Happo-One"
          ariaLabel="To"
          restoreOnBlur
        />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 300)); // past the 150 ms debounce
    expect(suggest).not.toHaveBeenCalled();
  });

  it("typing after the label does search", async () => {
    const suggest = vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchBox
          onSelect={vi.fn()}
          near={NEAR}
          label="Hakuba Happo-One"
          ariaLabel="To"
          restoreOnBlur
        />
      </QueryClientProvider>,
    );
    const input = screen.getByRole("combobox", { name: "To" });
    input.focus();
    fireEvent.change(input, { target: { value: "Cortina" } });
    await waitFor(() => expect(suggest).toHaveBeenCalledWith("Cortina", NEAR));
  });
});

// Code review of v1.8: Enter must never pick something nobody chose (spec: nothing a
// search does edits the trip without an explicit choice), and Japanese input must work.
describe("SearchBox Enter picks only an explicit choice", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  function renderFilled() {
    const onSelect = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchBox
          onSelect={onSelect}
          near={NEAR}
          label="Hakuba Happo-One"
          ariaLabel="To"
          restoreOnBlur
        />
      </QueryClientProvider>,
    );
    return { onSelect, input: screen.getByRole("combobox", { name: "To" }) };
  }

  it("focus then Enter on a filled box picks nothing (not the top recent or My hotel)", () => {
    rememberRecent(hotelHakuba);
    const { input, onSelect } = renderFilled();
    input.focus();
    fireEvent.focus(input); // opens the list: the recents are showing
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("an arrow-key choice from the recents then Enter is a pick", () => {
    rememberRecent(hotelHakuba);
    const { input, onSelect } = renderFilled();
    input.focus();
    fireEvent.focus(input); // the recents open
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: hotelHakuba.id }),
    );
  });

  it("Escape then a quick Enter does not pick the abandoned draft's top result", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input, onSelect } = renderFilled();
    input.focus();
    fireEvent.change(input, { target: { value: "Hotel" } });
    await screen.findAllByRole("option");
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Enter that confirms a Japanese conversion (IME composing) picks nothing", async () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
    const { input, onSelect } = renderFilled();
    input.focus();
    fireEvent.change(input, { target: { value: "はくば" } });
    await screen.findAllByRole("option");
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onSelect).not.toHaveBeenCalled();
    expect(input).toHaveValue("はくば");
  });
});

it("a chip alone asks for the nearest places, not for its own name", async () => {
  const ask = vi.spyOn(api, "fetchSuggestions").mockResolvedValue([tokyuStop]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SearchBox near={NEAR} onSelect={() => {}} category="stops" />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(ask).toHaveBeenCalledWith("", NEAR, "stops"));
});

describe("SearchBox with the categories in its panel (v1.38)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q === "(width < 48rem)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([hotelHakuba]);
  });
  afterEach(() => vi.unstubAllGlobals());

  // the shell's part: the category lives outside, and home shows the chips in their own row
  function Shell({ folded }: { folded: boolean }) {
    const [category, setCategory] = useState<SearchCategory | null>(null);
    return (
      <I18nProvider>
        {!folded && (
          <CategoryChips category={category} onChange={setCategory} />
        )}
        <SearchBox
          onSelect={() => {}}
          restoreOnBlur
          categoriesInPanel={folded}
          category={category}
          onCategoryChange={setCategory}
        />
        <output data-testid="category">{category ?? "none"}</output>
      </I18nProvider>
    );
  }
  const ui = (folded: boolean, client: QueryClient) => (
    <QueryClientProvider client={client}>
      <Shell folded={folded} />
    </QueryClientProvider>
  );
  const start = (folded: boolean) => {
    const client = new QueryClient();
    const view = render(ui(folded, client));
    return { fold: () => view.rerender(ui(true, client)) };
  };
  const box = () => screen.getByRole("combobox");
  const chip = () => screen.getByRole("button", { name: "Food & drink" });
  const chosen = () => screen.getByTestId("category").textContent;

  it("a category picked at home goes as the row folds, and the panel does not open", async () => {
    const { fold } = start(false);
    fireEvent.click(chip());
    expect(await screen.findByRole("option")).toBeInTheDocument();
    fold();
    expect(chosen()).toBe("none");
    expect(screen.queryByRole("button", { name: "Food & drink" })).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("focus moving from the box to a chip keeps the panel; leaving both closes it", () => {
    start(true);
    act(() => box().focus());
    act(() => chip().focus());
    expect(chip()).toHaveFocus();
    fireEvent.click(chip());
    expect(chosen()).toBe("food");
    expect(box()).toHaveFocus();
    act(() => box().blur());
    expect(chosen()).toBe("none");
    expect(screen.queryByRole("button", { name: "Food & drink" })).toBeNull();
  });

  it("switching a chip off again keeps the panel open", () => {
    start(true);
    act(() => box().focus());
    fireEvent.click(chip());
    fireEvent.click(chip());
    expect(chosen()).toBe("none");
    expect(chip()).toBeInTheDocument();
  });

  it("Back and Escape, from the box or a chip, close it and drop the category", async () => {
    start(true);
    const leaveBy = [
      () => fireEvent.click(screen.getByRole("button", { name: "Back" })),
      () => fireEvent.keyDown(box(), { key: "Escape" }),
      () => {
        act(() => chip().focus());
        // handled: an open card must not close on the same key
        expect(fireEvent.keyDown(chip(), { key: "Escape" })).toBe(false);
      },
    ];
    for (const leave of leaveBy) {
      act(() => box().blur());
      act(() => box().focus());
      fireEvent.click(chip());
      await screen.findByRole("option");
      leave();
      expect(chosen()).toBe("none");
      expect(screen.queryByRole("button", { name: "Food & drink" })).toBeNull();
    }
  });
});

describe("resorts outside the valley (SPEC-japan-resorts)", () => {
  const niseko: Suggestion = {
    id: "jp:niseko-united",
    kind: "resort",
    name: "Niseko United",
    nameJa: "ニセコユナイテッド",
    coord: { lat: 42.86, lng: 140.7 },
    detail: "Ski resort · Hokkaido",
    match: [0, 6],
    source: "index",
  };
  const box = (japan: boolean) => (
    <QueryClientProvider client={new QueryClient()}>
      <SearchBox onSelect={() => {}} near={NEAR} japan={japan} />
    </QueryClientProvider>
  );
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("a box that starts or ends a trip neither asks for them nor offers a recent one", async () => {
    rememberRecent(niseko);
    rememberRecent(tokyuStop);
    const ask = vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    const { unmount } = render(box(false));
    fireEvent.focus(screen.getByRole("combobox"));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "niseko" },
    });
    await waitFor(() => expect(ask).toHaveBeenCalledWith("niseko", NEAR));
    unmount();

    render(box(true));
    fireEvent.focus(screen.getByRole("combobox"));
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "niseko" },
    });
    await waitFor(() =>
      expect(ask).toHaveBeenCalledWith("niseko", NEAR, null, true),
    );
  });

  it("names the prefecture in Japanese too", () => {
    const resorts: { prefecture: { name: { en: string; ja: string } } }[] =
      JSON.parse(readFileSync("../../data/japan_resorts.json", "utf8"));
    for (const { name } of resorts.map((r) => r.prefecture))
      expect(ja.placeTypes[name.en], name.en).toBe(name.ja);
  });
});

describe("wrapWhileEditing (route panel From/To)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("wraps focused text via a matching sizer without changing unfocused markup", () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchBox
          onSelect={() => {}}
          near={NEAR}
          label="Hakuba Happo-One Snow Resort"
          restoreOnBlur
          wrapWhileEditing
        />
      </QueryClientProvider>,
    );
    const field = screen.getByRole("combobox");
    expect(field.tagName).toBe("TEXTAREA");
    expect(container.querySelector("[data-box-sizer]")).toBeNull();
    expect(container.querySelector("[data-box-text]")).not.toHaveClass(
      "hidden",
    );

    fireEvent.focus(field);
    const sizer = container.querySelector("[data-box-sizer]");
    expect(sizer).not.toBeNull();
    expect(sizer?.textContent).toContain("Hakuba Happo-One Snow Resort");
    expect(container.querySelector("[data-box-text]")).toHaveClass("hidden");

    fireEvent.blur(field);
    expect(container.querySelector("[data-box-sizer]")).toBeNull();
    expect(container.querySelector("[data-box-text]")).not.toHaveClass(
      "hidden",
    );
  });

  it("prevents Enter from inserting newlines and strips pasted line breaks", () => {
    vi.spyOn(api, "fetchSuggestions").mockResolvedValue([]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchBox onSelect={() => {}} near={NEAR} wrapWhileEditing />
      </QueryClientProvider>,
    );
    const field = screen.getByRole("combobox");
    fireEvent.focus(field);

    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    field.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);

    fireEvent.change(field, {
      target: { value: "Hakuba Happo-One\nSnow Resort" },
    });
    expect(field).toHaveValue("Hakuba Happo-One Snow Resort");
  });
});

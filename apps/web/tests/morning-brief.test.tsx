import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MorningBrief } from "@/components/MorningBrief";
import type { Brief, Resort, ResortSnow, WeatherSnapshot } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { briefFacts } from "@/lib/share/facts";
import { shareCard } from "@/lib/share/layout";
import { wordsOf } from "@/lib/share/png-text";

const PAGE = "Reported by the resort (hakubavalley.com)";
const AT = "2027-01-05T07:10:00+09:00";
const RESORTS = [
  ["goryu", "ABLE Hakuba GORYU"],
  ["cortina", "Hakuba Cortina Snow Resort"],
].map(([id, en]) => ({ id, name: { en, ja: en } }) as Resort);

const snow = (resortId: string, cm: number | null) =>
  ({
    resortId,
    newSnowCm: cm,
    newSnowSource: cm === null ? "Open-Meteo model estimate" : PAGE,
    newSnowAsOf: AT,
    reportedDepthCm: 120,
    source: PAGE,
    asOf: AT,
    lifts: { open: 3, total: 6, source: PAGE, asOf: AT },
  }) as ResortSnow;
const brief = (over: Partial<Brief> = {}): Brief => ({
  day: "2027-01-05",
  pick: "cortina",
  noPick: null,
  reporting: 1,
  resorts: [snow("cortina", 41), snow("goryu", null)],
  ...over,
});
const weather = (...closed: string[]) =>
  ({
    resorts: RESORTS.map(({ id }) => ({
      resortId: id,
      isOpen: !closed.includes(id),
    })),
  }) as WeatherSnapshot;
const minutesAfter = (n: number) => new Date(Date.parse(AT) + n * 60_000);
const show = (b: Brief | null, w = weather()) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MorningBrief brief={b} resorts={RESORTS} weather={w} />
    </QueryClientProvider>,
  );

afterEach(() => vi.useRealTimers());

describe("the morning brief", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) }));
  afterEach(() => vi.useRealTimers());

  it("read on a later day, calls nothing this morning's or today's", () => {
    vi.setSystemTime(new Date("2027-01-08T07:10:00+09:00"));
    const { container } = show(brief());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Hakuba morning report",
    );
    expect(container).toHaveTextContent("5 January 2027");
    expect(container).toHaveTextContent("New snow, earlier report");
    expect(container).not.toHaveTextContent(/today|this morning/i);
  });

  it("shows the API's pick, and each resort's report with its source and time", () => {
    const { container } = show(brief());
    const hero = container.querySelector("[data-powder-pick='cortina']");
    expect(hero).toHaveTextContent("Powder Pick");
    expect(hero).toHaveTextContent("41cm");
    expect(hero).toHaveTextContent(
      "Updated · hakubavalley.com · 5 Jan 07:10 JST",
    );
    expect(screen.getByText(/^Tuesday,? 5 January 2027$/)).toBeVisible();

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[1]).getByText("—")).toBeVisible();
    expect(rows[1]).toHaveTextContent("New snow today: Not reported");
    expect(within(rows[1]).getByRole("link")).toHaveAttribute(
      "href",
      "/?area=goryu",
    );
  });

  it("crowns nobody when the API doesn't, and says why", () => {
    const { container } = show(
      brief({ pick: null, noPick: "too_few_reports" }),
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "No pick today",
    );
    expect(container).toHaveTextContent(
      "Only 1 resort has reported new snow so far today",
    );
    expect(container).not.toHaveTextContent("Powder Pick");
  });

  it("says Closed, and gives a closed resort neither the pick nor a place", () => {
    const { container } = show(
      brief({ resorts: [snow("cortina", 41), snow("goryu", 5)] }),
      weather("cortina"),
    );
    expect(
      container.querySelector("[data-powder-pick='goryu']"),
    ).toHaveTextContent("5cm");
    const [cortina, goryu] = screen.getAllByRole("listitem");
    expect(cortina).toHaveTextContent("–CortinaClosed");
    expect(goryu).toHaveTextContent("1GORYU");
    expect(goryu).not.toHaveTextContent("Closed");
    // only a closed row names the label, so its id in the page means "closed"
    expect(within(cortina).getByRole("link")).toHaveAccessibleDescription(
      /^Closed New snow today/,
    );
    expect(goryu.innerHTML).not.toContain("brief-closed-");
  });

  it("crowns nobody when only a closed resort has new snow", () => {
    const { container } = show(
      brief({ resorts: [snow("cortina", 41), snow("goryu", 0)] }),
      weather("cortina"),
    );
    expect(container.querySelector("[data-powder-pick='']")).toHaveTextContent(
      "Only closed resorts report new snow today",
    );
  });

  it("marks a report over 90 minutes old, as the home page does", () => {
    vi.useFakeTimers({ now: minutesAfter(90) });
    show(brief());
    expect(screen.queryByLabelText("Older than 90 minutes")).toBeNull();
    cleanup();
    vi.setSystemTime(minutesAfter(91));
    show(brief());
    // the pick, its row, and Goryu's depth and lifts: not its missing new snow
    expect(screen.getAllByLabelText("Older than 90 minutes")).toHaveLength(4);
  });

  it("writes the dates and the credits in Japanese, and Copernicus' notice as it is", () => {
    localStorage.setItem("hakuba:locale", "ja");
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <MorningBrief brief={brief()} resorts={RESORTS} weather={weather()} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    localStorage.clear();
    expect(container.querySelector("[data-powder-pick]")).toHaveTextContent(
      "更新 · hakubavalley.com · 1/5 07:10 JST",
    );
    expect(container.textContent).not.toMatch(/\d Jan|Runs and lifts/);
    expect(container).toHaveTextContent("地形は Copernicus WorldDEM-30 を加工");
    expect(container).toHaveTextContent(
      "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved",
    );
  });

  it("says so when the reports can't be read", () => {
    show(null);
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(screen.queryByText(/too few reports/i)).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("can't be read");
  });
});

describe("the brief's card", () => {
  const facts = (b: Brief, w = weather(), now = minutesAfter(5)) =>
    briefFacts(b, RESORTS, w, now);
  const words = (...of: Parameters<typeof facts>) =>
    wordsOf(shareCard(facts(...of), "story", "data:,"));

  it("is the pick's own card under the words Powder Pick", () => {
    expect(facts(brief()).area).toBe("cortina");
    expect(words(brief()).slice(0, 2)).toEqual(["Powder Pick", "Cortina"]);
    expect(words(brief())).toContain("41");
  });

  it("is the valley's, saying there is no pick", () => {
    const none = brief({ pick: null, noPick: "no_new_snow" });
    expect(facts(none).area).toBe("valley");
    expect(words(none).slice(0, 2)).toEqual([
      "No pick today",
      "No resort reports new snow today",
    ]);
    expect(words(none)).not.toContain("Powder Pick");
  });

  it("never crowns a closed resort, and calls it closed where it is named", () => {
    const two = brief({ resorts: [snow("cortina", 41), snow("goryu", 5)] });
    expect(facts(two, weather("cortina")).area).toBe("goryu");
    const all = words(two, weather("cortina", "goryu"));
    expect(all.slice(0, 2)).toEqual([
      "No pick today",
      "Only closed resorts report new snow today",
    ]);
    expect(all).toContain("Cortina (Closed)");
  });

  it("says Updated, and when a report is over 90 minutes old", () => {
    const old = "Updated · Older than 90 minutes";
    expect(words(brief(), weather(), minutesAfter(90))).toContain("Updated");
    expect(words(brief(), weather(), minutesAfter(90))).not.toContain(old);
    expect(words(brief(), weather(), minutesAfter(91))).toContain(old);
  });
});

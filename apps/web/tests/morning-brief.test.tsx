import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MorningBrief } from "@/components/MorningBrief";
import type { Brief, Resort, ResortSnow } from "@/lib/api";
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
const show = (b: Brief | null) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MorningBrief brief={b} resorts={RESORTS} />
    </QueryClientProvider>,
  );

describe("the morning brief", () => {
  it("shows the API's pick, and each resort's report with its source and time", () => {
    const { container } = show(brief());
    const hero = container.querySelector("[data-powder-pick='cortina']");
    expect(hero).toHaveTextContent("Powder Pick");
    expect(hero).toHaveTextContent("41cm");
    expect(hero).toHaveTextContent("hakubavalley.com · 5 Jan 07:10 JST");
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

  it("says so when the reports can't be read", () => {
    show(null);
    expect(screen.getByRole("alert")).toHaveTextContent("can't be read");
  });
});

describe("the brief's card", () => {
  const words = (b: Brief) =>
    wordsOf(shareCard(briefFacts(b, RESORTS), "story", "data:,"));

  it("is the pick's own card under the words Powder Pick", () => {
    expect(briefFacts(brief(), RESORTS).area).toBe("cortina");
    expect(words(brief()).slice(0, 2)).toEqual(["Powder Pick", "Cortina"]);
    expect(words(brief())).toContain("41");
  });

  it("is the valley's, saying there is no pick", () => {
    const none = brief({ pick: null, noPick: "no_new_snow" });
    expect(briefFacts(none, RESORTS).area).toBe("valley");
    expect(words(none).slice(0, 2)).toEqual([
      "No pick today",
      "No resort reports new snow today",
    ]);
    expect(words(none)).not.toContain("Powder Pick");
  });
});

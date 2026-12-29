import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JapanResortCard } from "@/components/JapanResortCard";
import type { JapanResort, JapanSnow } from "@/lib/api";
import { indoor, japanSnow, niseko, unlisted } from "./japan-fixture";

function show(
  resort: JapanResort,
  snow: JapanSnow | undefined,
  failed = false,
) {
  // the forecast: its own source, which here is down
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 502 })),
  );
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
      }
    >
      <JapanResortCard
        resort={resort}
        snow={snow}
        snowFailed={failed}
        onClose={() => {}}
        onTable={() => {}}
      />
    </QueryClientProvider>,
  );
}
afterEach(() => vi.unstubAllGlobals());

const status = () =>
  document.querySelector("[data-runs-open]")?.getAttribute("data-runs-open");

describe("JapanResortCard", () => {
  it("gives each area's runs and depth, with the source of the number", () => {
    show(niseko, japanSnow);
    expect(status()).toBe("open");
    expect(screen.getByText("150–270")).toBeInTheDocument();
    expect(screen.getByText("Annupuri").closest("li")).toHaveTextContent(
      "AnnupuriSome runs open150 cm",
    );
    expect(document.querySelector("[data-japan-depth]")).toHaveTextContent(
      "Weathernews",
    );
    expect(screen.getByText("929 m (257–1186 m)")).toBeInTheDocument();
    expect(
      screen.getByText("Chair lift × 20, Gondola × 6"),
    ).toBeInTheDocument();
    expect(screen.getByText("67.8 km")).toBeInTheDocument();
  });

  it("a resort nobody reports on is unknown, not closed and not 0 cm", () => {
    show(unlisted, japanSnow);
    expect(status()).toBe("unknown");
    expect(screen.getByText("Not known if open")).toBeInTheDocument();
    expect(document.querySelector("[data-no-reports]")).not.toBeNull();
    expect(document.querySelector("[data-japan-depth]")).toHaveTextContent("—");
    expect(document.body).not.toHaveTextContent(/\b0 cm/);
    // no website of its own: the map link still leads somewhere
    expect(screen.queryByText(/Official site/)).toBeNull();
    expect(screen.getByRole("link", { name: /Google Maps/ })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=35.48,136.02",
    );
  });

  it("says nothing of the runs while the reports load, and that they failed when they did", () => {
    const { unmount } = show(niseko, undefined);
    expect(status()).toBeUndefined();
    unmount();
    show(niseko, undefined, true);
    expect(status()).toBe("unknown");
    expect(
      screen.getByText("Couldn't load the snow reports."),
    ).toBeInTheDocument();
  });

  it("offers no 3D table and no parchment map where there is no slope", () => {
    const { unmount } = show(niseko, japanSnow);
    expect(screen.getByRole("button", { name: "See it in 3D" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Parchment map" })).toBeVisible();
    expect(document.querySelector("[data-no-terrain]")).toBeNull();
    unmount();
    show(indoor, japanSnow);
    expect(screen.queryByRole("button", { name: "See it in 3D" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Parchment map" })).toBeNull();
    expect(document.querySelector("[data-no-terrain]")).toHaveTextContent(
      "no slope here",
    );
  });

  it("opens from a list the browser kept from before the API sent flags", () => {
    const { flags: _, ...kept } = niseko;
    show(kept as JapanResort, japanSnow);
    expect(screen.getByRole("button", { name: "See it in 3D" })).toBeVisible();
  });

  it("says that the forecast failed", async () => {
    show(niseko, japanSnow);
    expect(screen.getByText("Loading the forecast…")).toBeInTheDocument();
    expect(
      await screen.findByText("Couldn't load the forecast."),
    ).toBeInTheDocument();
  });
});

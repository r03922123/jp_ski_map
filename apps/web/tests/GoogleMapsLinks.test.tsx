import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GoogleMapsLinks } from "@/components/GoogleMapsLinks";
import { PinCard } from "@/components/PinCard";
import { ResortCard } from "@/components/ResortCard";
import { directionsUrl, restaurantsUrl } from "@/lib/google-maps";
import { I18nProvider } from "@/lib/i18n";
import { isLodgingId } from "@/lib/saved-places";

const HOTEL = { lat: 36.69711, lng: 137.85393 };

afterEach(() => localStorage.clear());

// SPEC-web-app v1.53: Google's documented "Maps URLs", with no key and no origin
describe("Google Maps links", () => {
  it("ask for restaurants near the place, and the way to it", () => {
    expect(restaurantsUrl(HOTEL)).toBe(
      "https://www.google.com/maps/search/?api=1&query=restaurants+near+36.69711%2C137.85393",
    );
    expect(directionsUrl(HOTEL)).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=36.69711%2C137.85393",
    );
  });

  it("open in a new tab, send no referrer, and say where they lead", () => {
    render(<GoogleMapsLinks coord={HOTEL} />);
    const food = screen.getByRole("link", { name: /^Nearby restaurants/ });
    const way = screen.getByRole("link", { name: /^Directions/ });
    expect(food).toHaveAttribute("href", restaurantsUrl(HOTEL));
    expect(way).toHaveAttribute("href", directionsUrl(HOTEL));
    for (const link of [food, way]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).toHaveAccessibleName(/Google Maps \(opens in a new tab\)$/);
    }
  });

  it("are in Japanese on the Japanese page", async () => {
    localStorage.setItem("hakuba:locale", "ja");
    render(
      <I18nProvider>
        <GoogleMapsLinks coord={HOTEL} />
      </I18nProvider>,
    );
    expect(
      await screen.findByRole("link", { name: /^近くのレストラン/ }),
    ).toHaveAccessibleName(/Google マップ/);
    expect(screen.getByRole("link", { name: /^経路/ })).toBeInTheDocument();
  });

  it("stand on a hotel pin's card, and a hotel is known by its id", () => {
    render(
      <PinCard
        name="Hotel Hakuba"
        coord={HOTEL}
        onStart={() => {}}
        onClose={() => {}}
        mapsLinks={<GoogleMapsLinks coord={HOTEL} />}
      />,
    );
    expect(
      screen.getByRole("link", { name: /^Nearby restaurants/ }),
    ).toBeInTheDocument();
    expect(isLodgingId("osm:way/1")).toBe(true);
    expect(isLodgingId("overture:ab")).toBe(true);
    // a guide's rental shop, a dropped pin
    expect(isLodgingId("rhythm")).toBe(false);
    expect(isLodgingId(null)).toBe(false);
  });

  it("are on a resort's full report, and off a phone's half sheet", () => {
    const card = (full: boolean) => (
      <ResortCard
        name={{ en: "Hakuba Happo-One", ja: "白馬八方尾根" }}
        website="https://www.happo-one.jp/en/"
        summary={null}
        failed={false}
        full={full}
        onClose={() => {}}
        mapsLinks={<GoogleMapsLinks coord={HOTEL} />}
      />
    );
    const { container, rerender } = render(card(true));
    const row = () =>
      container.querySelector("[data-google-maps]")?.parentElement;
    expect(row()).not.toHaveClass("max-md:hidden");
    rerender(card(false));
    expect(row()).toHaveClass("max-md:hidden");
  });
});

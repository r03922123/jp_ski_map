import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ResortMarkers } from "@/components/map/ResortMarkers";
import type { Resort, ResortWeather } from "@/lib/api";
import { modelSnow, reportedSnow } from "./fixtures/snow";

vi.mock("react-map-gl/maplibre", () => ({
  Marker: ({ children }: { children: React.ReactNode }) => children,
}));

const happo = {
  id: "happo-one",
  name: { en: "Hakuba Happo-One Snow Resort", ja: "白馬八方尾根スキー場" },
  accessPoints: [{ id: "a", coord: { lat: 36.7, lng: 137.8 } }],
} as Resort;
const pin = (snow = reportedSnow(), isOpen: boolean | null = true) => {
  const view = render(
    <ResortMarkers
      resorts={[happo]}
      selectedResortId={null}
      piloting={false}
      weatherByResort={new Map([["happo-one", { isOpen } as ResortWeather]])}
      snowByResort={new Map([["happo-one", snow]])}
      onSelectResort={() => {}}
    />,
  );
  const button = screen.getByRole("button", {
    name: "Hakuba Happo-One Snow Resort",
  });
  const text = button.textContent;
  const closed = button.hasAttribute("data-closed");
  const pictures = button.querySelectorAll("img, svg").length;
  view.unmount();
  return { text, closed, pictures };
};

it("is a name and the reported depth, with no temperature or weather", () => {
  expect(pin()).toEqual({
    text: "Happo-OneReported depth 70 cm",
    closed: false,
    pictures: 0,
  });
});

it("never puts a model's depth on the pin", () => {
  expect(pin(modelSnow()).text).toMatch(/—$/);
});

it("marks a closed resort in words too, not by colour alone", () => {
  const { text, closed } = pin(reportedSnow(), false);
  expect(closed).toBe(true);
  expect(text).toMatch(/^Closed/);
});

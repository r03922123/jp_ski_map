import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ResortMarkers } from "@/components/map/ResortMarkers";
import type { Resort, ResortWeather } from "@/lib/api";
import { modelSnow, reportedSnow } from "./fixtures/snow";

vi.mock("react-map-gl/maplibre", () => ({
  Marker: ({
    children,
    style,
  }: {
    children: React.ReactNode;
    style?: React.CSSProperties;
  }) => (
    <div data-testid="marker" style={style}>
      {children}
    </div>
  ),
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
    name: /^Hakuba Happo-One Snow Resort/,
  });
  const text = button.textContent;
  const name = button.getAttribute("aria-label");
  const closed = button.hasAttribute("data-closed");
  const pictures = button.querySelectorAll("img, svg").length;
  view.unmount();
  return { text, name, closed, pictures };
};

it("is a name and the reported depth, with no temperature or weather", () => {
  expect(pin()).toEqual({
    text: "Happo-One70 cm",
    name: "Hakuba Happo-One Snow Resort, Reported depth 70 cm",
    closed: false,
    pictures: 0,
  });
});

it("never puts a model's depth on the pin", () => {
  expect(pin(modelSnow()).text).toMatch(/—$/);
});

it("marks a closed resort in words too, not by colour alone", () => {
  const { name, closed } = pin(reportedSnow(), false);
  expect(closed).toBe(true);
  expect(name).toBe(
    "Hakuba Happo-One Snow Resort, Closed, Reported depth 70 cm",
  );
});

it("leaves the stacking to the table while it is on it", () => {
  const stack = (onTable: boolean) => {
    const view = render(
      <ResortMarkers
        resorts={[happo]}
        selectedResortId={null}
        piloting={false}
        onTable={onTable}
        onSelectResort={() => {}}
      />,
    );
    const { zIndex } = screen.getByTestId("marker").style;
    view.unmount();
    return zIndex;
  };
  expect(stack(true)).toBe("");
  expect(stack(false)).toBe("1");
});

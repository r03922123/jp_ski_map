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
const pin = (
  snow = reportedSnow(),
  isOpen: boolean | null = true,
  projection: "snow" | null = null,
) => {
  const view = render(
    <ResortMarkers
      resorts={[happo]}
      selectedResortId={null}
      piloting={false}
      projection={projection}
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
    name: "Hakuba Happo-One Snow Resort, Reported depth 70 cm, Reported · hakubavalley.com · 12 Jan 06:05",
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
    "Hakuba Happo-One Snow Resort, Closed, Reported depth 70 cm, Reported · hakubavalley.com · 12 Jan 06:05",
  );
});

it("marks a model's new snow as an estimate on the pin, and a report not", () => {
  const model = pin(modelSnow(), true, "snow");
  expect(model.text).toBe("Happo-One46 cm est.");
  expect(model.name).toContain("New snow, 24 h 46 cm est., Model estimate");
  const reported = pin(
    reportedSnow({
      newSnowCm: 10,
      newSnowSource: "Reported by the resort (hakubavalley.com)",
    }),
    true,
    "snow",
  );
  expect(reported.text).toBe("Happo-One10 cm");
  expect(reported.name).toContain("New snow today 10 cm, Reported");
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

// physical test, 2026-12-26: the names stood on the map for seconds before their numbers
it("holds a label back until its number is in, unless it has none to wait for", () => {
  const label = (
    snow: Map<string, ReturnType<typeof reportedSnow>> | undefined,
    snowWaiting: boolean,
  ) => {
    const view = render(
      <ResortMarkers
        resorts={[happo]}
        selectedResortId={null}
        piloting={false}
        snowByResort={snow}
        snowWaiting={snowWaiting}
        onSelectResort={() => {}}
      />,
    );
    const held = screen.getByRole("button").hasAttribute("data-waiting");
    view.unmount();
    return held;
  };
  expect(label(new Map(), true)).toBe(true);
  expect(label(new Map([["happo-one", reportedSnow()]]), true)).toBe(false);
  expect(label(new Map(), false)).toBe(false); // no answer is coming
  expect(label(undefined, true)).toBe(false); // over a route the names stand alone
});

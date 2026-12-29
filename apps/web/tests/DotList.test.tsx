import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DotList } from "@/components/map/DotList";
import { japanDots } from "@/lib/japan";
import { indoor, japanSnow, niseko, unlisted } from "./japan-fixture";

// a map that shows everything north of `south`
let south = 30;
const handlers = new Set<() => void>();
const map = {
  getBounds: () => ({ contains: ([, lat]: number[]) => lat > south }),
  on: (_: string, f: () => void) => handlers.add(f),
  off: (_: string, f: () => void) => handlers.delete(f),
};

const dots = japanDots(
  [unlisted, niseko, { ...indoor, coord: { lat: 35.77, lng: 139.42 } }],
  japanSnow,
  "en",
);

describe("the dots for the keyboard (SPEC-japan-resorts)", () => {
  beforeEach(() => {
    south = 30;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 502 })),
    );
  });
  const show = () => {
    const [onActive, onSelect] = [vi.fn(), vi.fn()];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DotList
          map={map as never}
          dots={dots}
          onActive={onActive}
          onSelect={onSelect}
        />
      </QueryClientProvider>,
    );
    return { list: screen.getByRole("menu"), onActive, onSelect };
  };
  const chosen = () =>
    screen
      .getAllByRole("menuitem")
      .find((row) => row.hasAttribute("data-active")) as HTMLElement;

  it("is one stop for Tab, from north to south, and Enter opens a resort", () => {
    const { list, onActive, onSelect } = show();
    expect(list).toHaveAttribute("tabindex", "0");
    act(() => list.focus());
    expect(chosen()).toHaveTextContent("Niseko United150–270 cm");
    expect(onActive).toHaveBeenLastCalledWith("jp:niseko-united");
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(chosen()).toHaveTextContent("Sayama Ski AreaNot known if open");
    expect(list).toHaveAttribute("aria-activedescendant", chosen().id);
    fireEvent.keyDown(list, { key: "End" });
    fireEvent.keyDown(list, { key: "ArrowDown" }); // the last one stays
    expect(chosen()).toHaveTextContent("Makino Kogen");
    fireEvent.keyDown(list, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("jp:makino-kogen");
    act(() => list.blur());
    expect(onActive).toHaveBeenLastCalledWith(null);
  });

  it("holds the resorts in view, and says when there are none", () => {
    const { list } = show();
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    south = 40;
    act(() => {
      for (const moved of handlers) moved();
    });
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
    south = 50;
    act(() => {
      for (const moved of handlers) moved();
    });
    expect(list).toHaveTextContent("No ski resort in view.");
  });
});

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LiveCamCard } from "@/components/LiveCamCard";
import type { Resort } from "@/lib/api";

const goryu: Resort = {
  id: "goryu",
  name: { en: "ABLE Hakuba GORYU", ja: "エイブル白馬五竜" },
  region: "hakuba-valley",
  website: "https://www.hakubaescal.com/winter/",
  accessPoints: [
    {
      id: "goryu-escal",
      name: { en: "Escal Plaza", ja: "エスカルプラザ" },
      coord: { lat: 36.66345, lng: 137.83502 },
      coordSource: "osm",
    },
  ],
  stats: {
    baseElevationM: 750,
    topElevationM: 1676,
    verticalM: 926,
    gondolas: 1,
    chairLifts: 11,
    runs: 15,
    longestRunM: 5000,
    totalRunsM: 24000,
    areaHa: 125,
    terrainPct: { beginner: 35, intermediate: 40, advanced: 25 },
    nightSkiing: true,
    dayTicketJpy: 8500,
  },
  hakubaValleyPass: true,
  statsSource: "test",
  liveCameras: [
    {
      label: "Live Camera 1",
      url: "https://www.youtube.com/watch?v=i37JRcBR5kc",
      kind: "youtube",
      source: "https://japan-skiguide.com/guide/htm/r0041ens.htm",
    },
    {
      label: "Live Camera 2",
      url: "https://www.happo-one.jp/gelande/livecamera/",
      kind: "webpage",
      source: "https://japan-skiguide.com/guide/htm/r0142ens.htm",
    },
  ],
};

describe("LiveCamCard", () => {
  it("renders YouTube embed for youtube feeds and switches tabs to webpage feeds", () => {
    render(<LiveCamCard resort={goryu} onClose={vi.fn()} />);

    const iframe = screen.getByTitle("ABLE Hakuba GORYU Live Camera 1");
    expect(iframe.getAttribute("src")).toBe(
      "https://www.youtube-nocookie.com/embed/i37JRcBR5kc?playsinline=1&rel=0",
    );
    expect(screen.getByText("Open Live Camera 1 ↗")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Live Camera 2" }));
    expect(screen.queryByTitle("ABLE Hakuba GORYU Live Camera 1")).toBeNull();
    expect(screen.getByText("Open Live Camera 2 ↗")).toBeTruthy();
    expect(screen.getByText("via happo-one.jp")).toBeTruthy();
  });
});

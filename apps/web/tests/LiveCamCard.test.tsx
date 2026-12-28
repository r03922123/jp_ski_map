import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANSWER_MS, PICTURE_MS } from "@/components/CamPlayer";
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

const FRAME = "ABLE Hakuba GORYU Live Camera 1";
const player = () => screen.queryByTitle(FRAME) as HTMLIFrameElement | null;

/** What YouTube's player posts to the page. */
function say(
  message: object,
  from: { origin?: string; source?: Window | null } = {},
) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://www.youtube-nocookie.com",
        source: player()?.contentWindow,
        data: JSON.stringify(message),
        ...from,
      }),
    );
  });
}
const state = (playerState: number, isLive?: boolean) =>
  say({
    event: "infoDelivery",
    info: {
      playerState,
      // the channel's name: the video's details are in
      ...(isLive !== undefined && { videoData: { isLive, author: "Goryu" } }),
    },
  });
/** as the real player starts: it calls every video "not live" until it plays */
const answer = () =>
  say({
    event: "initialDelivery",
    info: { playerState: 3, videoData: { isLive: false } },
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

function expectFailed() {
  expect(screen.getByText("Can't get the picture right now")).toBeTruthy();
  expect(player()).toBeNull();
  expect(screen.queryByText("Live now")).toBeNull();
  expect(
    screen.getByRole("link", { name: /source page/ }).getAttribute("href"),
  ).toBe("https://japan-skiguide.com/guide/htm/r0041ens.htm");
}

describe("LiveCamCard's stream", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    render(<LiveCamCard resort={goryu} onClose={vi.fn()} />);
  });
  afterEach(() => vi.useRealTimers());

  it("says live only while a live stream plays", () => {
    expect(screen.getByText("Connecting to the camera…")).toBeTruthy();
    answer();
    expect(screen.queryByText("Connecting to the camera…")).toBeNull();
    expect(screen.queryByText("Live now")).toBeNull();
    state(1, true);
    expect(screen.getByText("Live now")).toBeTruthy();
    wait(ANSWER_MS + PICTURE_MS);
    expect(player()).toBeTruthy();
    state(2);
    expect(screen.queryByText("Live now")).toBeNull();
    state(1);
    expect(screen.getByText("Live now")).toBeTruthy();
  });

  it("fails on the player's error, and tries again", () => {
    answer();
    say({ event: "onError", info: 150 });
    expectFailed();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(player()).toBeTruthy();
    expect(screen.queryByText("Can't get the picture right now")).toBeNull();
  });

  it("fails when the player never answers", () => {
    wait(ANSWER_MS - 1);
    expect(player()).toBeTruthy();
    wait(1);
    expectFailed();
  });

  it("fails when the spinner never ends", () => {
    answer();
    wait(PICTURE_MS);
    expectFailed();
  });

  it("fails when the player stays black: no picture data gets through", () => {
    answer();
    state(-1, true);
    wait(PICTURE_MS);
    expectFailed();
  });

  it("waits for a tap where the browser blocks autoplay, then watches again", () => {
    answer();
    state(-1, true);
    say({ event: "onAutoplayBlocked" });
    wait(PICTURE_MS * 3);
    expect(player()).toBeTruthy();
    expect(screen.queryByText("Live now")).toBeNull();
    state(3);
    wait(PICTURE_MS);
    expectFailed();
  });

  it("finds a recording before it plays, with autoplay blocked too", () => {
    answer();
    act(() => {
      // both before React takes the player off the card
      const from = player()?.contentWindow;
      for (const message of [
        {
          event: "infoDelivery",
          info: {
            playerState: -1,
            videoData: { isLive: false, author: "Goryu" },
          },
        },
        { event: "onAutoplayBlocked" },
      ])
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "https://www.youtube-nocookie.com",
            source: from,
            data: JSON.stringify(message),
          }),
        );
    });
    expectFailed();
  });

  it("fails on the player's error screen, which may come without onError", () => {
    answer();
    say({ event: "onAutoplayBlocked" });
    say({
      event: "infoDelivery",
      info: {
        playerState: -1,
        videoData: { isLive: true, author: "Goryu", errorCode: "auth" },
      },
    });
    expectFailed();
  });

  it("waits for the video's details before calling it a recording", () => {
    answer();
    // seen between two "live" messages of a real stream: no details, and "not live"
    state(-1, true);
    say({
      event: "infoDelivery",
      info: { playerState: 3, videoData: { isLive: false, author: "" } },
    });
    expect(player()).toBeTruthy();
    state(1);
    expect(screen.getByText("Live now")).toBeTruthy();
  });

  it("says a picture that isn't playing is a still", () => {
    const still = "Still picture, not live. Press play.";
    answer();
    state(-1, true);
    say({ event: "onAutoplayBlocked" });
    expect(screen.getByText(still)).toBeTruthy();
    expect(screen.queryByText("Live now")).toBeNull();
    state(1, true);
    expect(screen.queryByText(still)).toBeNull();
    state(2);
    expect(screen.getByText(still)).toBeTruthy();
  });

  it("does not pass a finished stream's recording off as live", () => {
    answer();
    state(1, false);
    expectFailed();
  });

  it("fails when the stream ends while watched", () => {
    answer();
    state(1, true);
    state(0);
    expectFailed();
  });

  it("ignores messages that aren't this player's", () => {
    say({ event: "onError", info: 150 }, { origin: "https://evil.example" });
    say({ event: "onError", info: 150 }, { source: window });
    expect(player()).toBeTruthy();
    expect(screen.getByText("Connecting to the camera…")).toBeTruthy();
  });

  it("starts the next feed fresh after one failed", () => {
    say({ event: "onError", info: 150 });
    fireEvent.click(screen.getByRole("tab", { name: "Live Camera 2" }));
    expect(screen.queryByText("Can't get the picture right now")).toBeNull();
    expect(screen.queryByText("Live now")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Live Camera 1" }));
    expect(player()).toBeTruthy();
  });
});

describe("LiveCamCard", () => {
  it("renders YouTube embed for youtube feeds and switches tabs to webpage feeds", () => {
    render(<LiveCamCard resort={goryu} onClose={vi.fn()} />);

    const iframe = screen.getByTitle("ABLE Hakuba GORYU Live Camera 1");
    expect(iframe.getAttribute("src")).toBe(
      "https://www.youtube-nocookie.com/embed/i37JRcBR5kc?playsinline=1&rel=0&autoplay=1&mute=1&enablejsapi=1",
    );
    expect(screen.getByText("Open Live Camera 1 ↗")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Live Camera 2" }));
    expect(screen.queryByTitle("ABLE Hakuba GORYU Live Camera 1")).toBeNull();
    expect(screen.getByText("Open Live Camera 2 ↗")).toBeTruthy();
    expect(screen.getByText("via happo-one.jp")).toBeTruthy();
  });
});

import { expect, type Page } from "@playwright/test";

/**
 * The live-camera flows, shared by live-cams.spec.ts (desktop) and live-cams-phone.spec.ts
 * (390 × 844). YouTube is stood in for: a real stream can end any day, and a red test should
 * mean the app broke. The stand-in posts the messages the real player was seen to post.
 */
const PLAYER = "https://www.youtube-nocookie.com/embed/**";

export type Stream =
  | "live"
  | "ended"
  | "recording"
  | "recording unplayed"
  | "autoplay blocked"
  | "silent"
  | "blocked";

export async function streams(page: Page, kind: Stream) {
  await page.unroute(PLAYER);
  await page.route(PLAYER, (route) => {
    if (kind === "blocked") return route.abort();
    const says = {
      live: `say("infoDelivery", { playerState: 1, videoData: { isLive: true, author: "Goryu" } })`,
      "autoplay blocked": `say("infoDelivery", { playerState: -1, videoData: { isLive: true, author: "Goryu" } }); say("onAutoplayBlocked")`,
      "recording unplayed": `say("infoDelivery", { playerState: -1, videoData: { isLive: false, author: "Goryu" } }); say("onAutoplayBlocked")`,
      recording: `say("infoDelivery", { playerState: 1, videoData: { isLive: false, author: "Goryu" } })`,
      ended: `say("onError", 150)`,
      silent: "",
    }[kind];
    return route.fulfill({
      contentType: "text/html",
      body: `<body style="margin:0;background:#246;color:#fff">stand-in stream<script>
        const say = (event, info) => parent.postMessage(JSON.stringify({ event, info }), "*");
        let asked = false;
        addEventListener("message", (e) => {
          if (asked || ${kind === "silent"} || JSON.parse(e.data).event !== "listening") return;
          asked = true;
          say("initialDelivery", { playerState: 3, videoData: { isLive: false } });
          say("onReady");
          ${says}
        });
      </script></body>`,
    });
  });
}

export const card = (page: Page) =>
  page.getByRole("group", { name: "ABLE Hakuba GORYU · Webcams" });

/** Turns the camera layer on and opens Goryu's cameras from its pin. */
export async function openGoryu(page: Page) {
  await page.goto("/");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Map layers", exact: true }).click();
  await page.getByRole("button", { name: "Cams", exact: true }).click();
  await page.keyboard.press("Escape");
  // the pin may stand under a panel or another pin: its own handler is what is tested
  await page.locator("[data-cam-marker='goryu']").dispatchEvent("click");
  await expect(card(page)).toBeVisible();
}

export async function expectLive(page: Page) {
  await expect(card(page).getByText("Live now")).toBeVisible();
  await expect(card(page).locator("iframe")).toBeVisible();
  await expect(card(page).locator("[data-cam-failed]")).toHaveCount(0);
}

/** The honest failure: words, a way to the source, and no player left on the card. */
export async function expectFailed(page: Page, timeout = 10_000) {
  await expect(
    card(page).getByText("Can't get the picture right now"),
  ).toBeVisible({ timeout });
  await expect(card(page).locator("iframe, img")).toHaveCount(0);
  await expect(card(page).getByText("Live now")).toHaveCount(0);
  const source = card(page).getByRole("link", { name: "Open the source page" });
  await expect(source).toBeInViewport({ ratio: 1 });
  await expect(source).toHaveAttribute(
    "href",
    "https://www.hakubagoryu.jp/en/live-camera/",
  );
}

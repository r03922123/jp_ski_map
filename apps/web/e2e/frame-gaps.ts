import type { Page, TestInfo } from "@playwright/test";

/**
 * How long the browser went without drawing. Without a GPU, leaving the 3D table can stop it
 * for a long time, and what waits for a frame (a camera move, a CSS transition, a tap) waits too.
 */
export async function watchFrames(page: Page) {
  await page.addInitScript(() => {
    const gaps: string[] = [];
    let last = performance.now();
    const seen = (now: number) => {
      if (now - last > 2_000)
        gaps.push(
          `${((now - last) / 1000).toFixed(1)} s from ${(last / 1000).toFixed(1)} s`,
        );
      last = now;
      requestAnimationFrame(() => seen(performance.now()));
    };
    seen(last);
    Object.assign(window, {
      __frameGaps: () => [
        ...gaps,
        `now ${((performance.now() - last) / 1000).toFixed(1)} s without one`,
      ],
    });
  });
}

/** In the job's log, passed or not: a limit is only as good as what it was measured on. */
export async function reportFrames(page: Page, info: TestInfo) {
  const gaps = await page.evaluate(() =>
    (window as unknown as { __frameGaps?: () => string[] }).__frameGaps?.(),
  );
  console.log(`[frames] ${info.title} (${info.status}): ${gaps?.join(", ")}`);
}

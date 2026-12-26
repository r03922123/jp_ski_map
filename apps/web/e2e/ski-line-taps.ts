import { expect, type Page } from "@playwright/test";

type Pair = [number, number];
type DevMap = {
  isMoving(): boolean;
  areTilesLoaded(): boolean;
  getZoom(): number;
  project(at: Pair): { x: number; y: number };
};

/** Where a line of this name is drawn now, point by point. */
export async function drawn(page: Page, name: string) {
  const { features } = await (await page.request.get("/api/ski-lines")).json();
  const line = features.find((f: { properties: { name: string | null } }) =>
    f.properties.name?.startsWith(name),
  );
  return page.evaluate((coordinates: Pair[]) => {
    const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
    return coordinates.map((c) => {
      const { x, y } = map.project(c);
      return { x, y };
    });
  }, line.geometry.coordinates);
}

export const atRest = (page: Page) =>
  page.waitForFunction(() => {
    const map = (window as unknown as { __hakubaMap?: DevMap }).__hakubaMap;
    return map && !map.isMoving() && map.areTilesLoaded();
  });

/** Where the line lies once the resort is framed. The camera first rests on the whole valley
 * (zoom 11), and moves once more as the ground comes in: a tap meant for either misses. */
export async function framedLine(page: Page, name: string) {
  let last = "";
  let points: { x: number; y: number }[] = [];
  await expect
    .poll(
      async () => {
        const ready = await page.evaluate(() => {
          const map = (window as unknown as { __hakubaMap?: DevMap })
            .__hakubaMap;
          return (
            !!map &&
            map.getZoom() > 11.5 &&
            !map.isMoving() &&
            map.areTilesLoaded()
          );
        });
        if (!ready) return false;
        points = await drawn(page, name);
        const now = JSON.stringify(points);
        const still = now === last;
        last = now;
        return still;
      },
      { timeout: 60_000, intervals: [1_000] },
    )
    .toBe(true);
  return points;
}

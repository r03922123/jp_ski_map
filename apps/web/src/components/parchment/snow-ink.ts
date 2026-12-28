import type { ResortSnow } from "@/lib/api";
import { headlineNewSnow } from "@/lib/snow-contract";

/**
 * How dark a resort is drawn. Only new snow the resort itself reported today gives it ink: a
 * model's estimate, no figure and no answer are all "none", drawn pale and broken, never as 0.
 */
export type SnowInk = { reported: true; tone: number } | { reported: false };

export const NO_INK: SnowInk = { reported: false };
/** No report: paler than the least reported snow (0.75), and still 3:1 on the paper. */
export const GHOST_OPACITY = 0.6;
/** On a day with little snow anywhere the most of it is still not black. */
const FULL_CM = 10;

export function inkOf(
  snow: Iterable<ResortSnow>,
): Map<string, Extract<SnowInk, { reported: true }>> {
  const cm = new Map<string, number>();
  for (const s of snow) {
    const fresh = headlineNewSnow(s);
    if (fresh?.reported) cm.set(s.resortId, Math.max(0, fresh.cm));
  }
  const most = Math.max(FULL_CM, ...cm.values());
  return new Map(
    [...cm].map(([id, v]) => [id, { reported: true as const, tone: v / most }]),
  );
}

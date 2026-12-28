/** Over this between two animation frames, one came late (30 a second, as when saving power, is fine). */
export const LATE_MS = 42;
/** This much late time in a row costs the light a step; the frame guard needs a second. */
const ENOUGH_MS = 250;
/** One long stop is a page loading or a tab coming back, not a slow device. */
const MOST_MS = 90;

/**
 * What the light gives up as frames come late: 0 nothing; 1 most of its pixels, haze, shafts
 * and reflection; 2 all of it. Feed it the time between animation frames, not between the
 * map's: a hand drawing the map slowly makes few of those on any device.
 */
export function pacer(onLevel: (level: 1 | 2) => void): (ms: number) => void {
  let level = 0;
  let late = 0;
  return (ms) => {
    late = ms > LATE_MS ? late + Math.min(ms, MOST_MS) : Math.max(0, late - ms);
    if (late < ENOUGH_MS || level === 2) return;
    late = 0;
    level++;
    onLevel(level as 1 | 2);
  };
}

/** Up to three frame samples per projection, stopping on the first recovery.
 * A new projection changes the rendering load. Ordinary wakes do not. */
export function recoveryBudget() {
  const attempts = 3;
  let left = attempts;
  return {
    take() {
      if (!left) return false;
      left--;
      return true;
    },
    recovered() {
      left = 0;
    },
    projectionChanged() {
      left = attempts;
    },
  };
}

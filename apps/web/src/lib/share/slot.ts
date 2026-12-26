/** The API reads the resorts' pages once per half-hour slot. */
const SLOT_MS = 30 * 60 * 1000;

/** Until the API reads the resorts' pages again, but at least a minute. */
export const secondsLeftInSlot = (now: Date): number =>
  Math.max(60, Math.floor((SLOT_MS - (now.getTime() % SLOT_MS)) / 1000));

/** The slot's start, for a link that is new whenever the snow may be: "2026-12-26T13:30Z". */
export const slotOf = (now: Date): string =>
  `${new Date(now.getTime() - (now.getTime() % SLOT_MS)).toISOString().slice(0, 16)}Z`;

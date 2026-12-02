import { useSyncExternalStore } from "react";
import { createLocalStore } from "@/lib/local-store";

/**
 * The rider's progress, on this device only (SPEC-progression). No positions, routes or
 * times finer than the day are ever stored.
 */
export const RIDER_KEY = "hakuba:rider";
export const RIDER_CORRUPT_KEY = "hakuba:rider-corrupt";
/** The current shape's version; see MIGRATIONS below for older ones. */
export const RIDER_VERSION = 2;
export const DEFAULT_NAME = "Rider";
export const MAX_AVATAR_DATA_URL_LENGTH = 250 * 1024;
const AVATAR_DATA_URL_RE =
  /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;

/** ISO dates (JST), e.g. "2026-01-02" */
export type Stamp = { resortId: string; firstAt: string; visits: string[] };
export type QuestState = {
  id: string;
  date: string;
  status: "active" | "done";
  doneAt?: string;
};
export type RiderState = {
  version: typeof RIDER_VERSION;
  name: string;
  stamps: Record<string, Stamp>;
  quests: QuestState[];
  stats: { km: { bus: number; walk: number }; trips: number };
  avatarDataUrl?: string;
};

export function isValidAvatarDataUrl(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length <= MAX_AVATAR_DATA_URL_LENGTH &&
    AVATAR_DATA_URL_RE.test(v)
  );
}

export function emptyRider(): RiderState {
  return {
    version: RIDER_VERSION,
    name: DEFAULT_NAME,
    stamps: {},
    quests: [],
    stats: { km: { bus: 0, walk: 0 }, trips: 0 },
  };
}

// --- validation -----------------------------------------------------------

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: unknown): v is string =>
  typeof v === "string" && DATE.test(v);
const isCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isStamp(v: unknown): v is Stamp {
  return (
    isRecord(v) &&
    typeof v.resortId === "string" &&
    isDate(v.firstAt) &&
    Array.isArray(v.visits) &&
    v.visits.every(isDate)
  );
}

function isQuest(v: unknown): v is QuestState {
  return (
    isRecord(v) &&
    typeof v.id === "string" &&
    isDate(v.date) &&
    (v.status === "active" || v.status === "done") &&
    (v.doneAt === undefined || isDate(v.doneAt))
  );
}

// --- migration --------------------------------------------------------------

type Migration = (old: Record<string, unknown>) => Record<string, unknown>;
/**
 * `MIGRATIONS[n]` turns a version-n save into version n+1, as a pure function. Every
 * change to RiderState's shape bumps `version` and adds a step here with a test
 * (SPEC-progression "Data"), so friends' stamps survive app updates.
 */
const MIGRATIONS: Record<number, Migration> = {
  1: (old) => ({ ...old, version: 2 }),
};

/** `steps` is for tests; the store always uses MIGRATIONS. */
export function parseRider(
  input: unknown,
  steps: Record<number, Migration> = MIGRATIONS,
): RiderState | null {
  if (!isRecord(input) || !Number.isInteger(input.version)) return null;
  let raw = input;
  // count with our own `v`, not raw.version, so a step that forgets to bump can't loop
  for (let v = input.version as number; v < RIDER_VERSION; v++) {
    const step = steps[v];
    if (!step) return null; // too old to read: the store keeps the raw value aside
    const next: unknown = step(raw);
    if (!isRecord(next)) return null;
    raw = next;
  }
  if (raw.version !== RIDER_VERSION || typeof raw.name !== "string")
    return null;
  const { stamps, quests, stats } = raw;
  if (!isRecord(stamps) || !Object.values(stamps).every(isStamp)) return null;
  if (!Array.isArray(quests) || !quests.every(isQuest)) return null;
  if (
    !isRecord(stats) ||
    !isRecord(stats.km) ||
    !isCount(stats.km.bus) ||
    !isCount(stats.km.walk) ||
    !isCount(stats.trips)
  )
    return null;
  if (
    raw.avatarDataUrl !== undefined &&
    !isValidAvatarDataUrl(raw.avatarDataUrl)
  ) {
    const { avatarDataUrl: _, ...rest } = raw;
    return rest as RiderState;
  }
  return raw as RiderState;
}

// --- store ------------------------------------------------------------------

export const riderStore = createLocalStore({
  key: RIDER_KEY,
  corruptKey: RIDER_CORRUPT_KEY,
  parse: parseRider,
  empty: emptyRider,
});

export function useRider(): RiderState {
  return useSyncExternalStore(
    riderStore.subscribe,
    riderStore.getSnapshot,
    riderStore.getServerSnapshot,
  );
}

export function setRiderAvatar(dataUrl: string | undefined): void {
  riderStore.update((current) => {
    if (dataUrl === undefined) {
      const { avatarDataUrl: _, ...rest } = current;
      return rest;
    }
    if (!isValidAvatarDataUrl(dataUrl)) return current;
    return { ...current, avatarDataUrl: dataUrl };
  });
}

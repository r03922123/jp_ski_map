import { useQuery } from "@tanstack/react-query";

/**
 * The ink that doesn't change with the day: made from open data by
 * pipeline/src/hakuba_pipeline/parchment.py, committed, and loaded in parts of its own so the
 * page's script stays small. Snow is never in here.
 */
type Named = { ja: string; en: string };
export type InkLine = Partial<Named> & {
  id: string;
  resort: string;
  kind: "run" | "lift";
  type?: string;
  level?: string;
  d: string;
};
export type Place = Named & {
  id: string;
  kind: "peak" | "hut" | "trailhead" | "station" | "rail" | "end";
  x: number;
  y: number;
  /** height above the sea, m (OpenStreetMap) */
  m?: number;
};
export type InkLines = {
  ski: InkLine[];
  links: { resorts: string[]; x: number; y: number; d: string }[];
  trails: { from: Place; to: Place; d: string }[];
  walks: { from: Named; to: Named; m: number; d: string }[];
  lakes: (Named & { x: number; y: number; size: number; d: string })[];
  rivers: (Named & { long: number; d: string })[];
  rail: string;
};
export type Strokes = { w: number; d: string }[];

const useInk = <T>(name: string, load: () => Promise<unknown>, wanted = true) =>
  useQuery({
    queryKey: ["parchment", "ink", name],
    queryFn: () => load() as Promise<T>,
    enabled: wanted,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  }).data;

export const useInkLines = () =>
  useInk<InkLines>(
    "lines",
    async () => (await import("./ink/lines.json")).default,
  );
export const useInkPlaces = () =>
  useInk<{ places: Place[] }>(
    "places",
    async () => (await import("./ink/places.json")).default,
  )?.places;
export const useInkGround = () =>
  useInk<{ away: Strokes; near: Strokes }>(
    "ground",
    async () => (await import("./ink/ground.json")).default,
  );
/** The finer strokes round the resorts: only once somebody comes that close. */
export const useInkGroundClose = (wanted: boolean) =>
  useInk<{ near: Strokes }>(
    "ground-close",
    async () => (await import("./ink/ground-close.json")).default,
    wanted,
  )?.near;

/** Every point of one of the ink files' paths: an M and one run of relative steps, repeated. */
export function pointsOf(d: string): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const part of d.split("M").slice(1)) {
    const [from, steps = ""] = part.replace("Z", "").split("l");
    const [mx, my] = from.match(/-?[\d.]+/g)?.map(Number) ?? [];
    let [x, y] = [mx, my];
    out.push({ x, y });
    const n = steps.match(/-?[\d.]+/g)?.map(Number) ?? [];
    for (let i = 0; i + 1 < n.length; i += 2) {
      x += n[i];
      y += n[i + 1];
      out.push({ x, y });
    }
  }
  return out;
}

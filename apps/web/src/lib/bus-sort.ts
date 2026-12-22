import type { BusOption } from "@/lib/api";

/** Walking at both ends of the ride (v1.35). */
export const walkOf = (o: BusOption) => o.walkS + (o.walkToPlaceS ?? 0);

const arrivalOf = (o: BusOption) => o.doorArrivesAt ?? o.arrivesAt;

export type BusSort = "arrival" | "walk";

/** Compare by rank arrays: the first key, then the next on a tie. */
const byRank =
  (rank: (o: BusOption) => number[]) => (a: BusOption, b: BusOption) => {
    const rb = rank(b);
    return rank(a).reduce((d, x, i) => d || x - rb[i], 0);
  };

const arrivalRank = (o: BusOption) => [
  Date.parse(arrivalOf(o) ?? o.departsAt),
  walkOf(o),
];

const walkRank = (o: BusOption) => {
  const at = arrivalOf(o);
  return [walkOf(o), at ? 0 : 1, Date.parse(at ?? o.departsAt)];
};

// shortcut: sorts only the options the API returned (3 per resort, 5 to a place);
// ask the API for a longer list if a farther trip with less walking should show up
export const sortOptions = (options: BusOption[], sort: BusSort) => {
  if (sort === "walk") return [...options].sort(byRank(walkRank));
  // A trip with no published arrival keeps its place in the API's order (by departure):
  // it may still arrive before a later timed trip. The timed trips fill the other places.
  const timed = options.filter(arrivalOf).sort(byRank(arrivalRank)).values();
  return options.map((o) => (arrivalOf(o) ? (timed.next().value ?? o) : o));
};

/** Wall-clock elapsed time including waiting and the final walk. */
export function elapsedSeconds(
  option: Pick<BusOption, "arrivesAt" | "doorArrivesAt">,
  departAt: string,
) {
  const arrival = option.doorArrivesAt ?? option.arrivesAt;
  if (!arrival) return null;
  const seconds =
    (Date.parse(arrival) - Date.parse(`${departAt}:00+09:00`)) / 1000;
  return seconds > 0 ? seconds : null;
}

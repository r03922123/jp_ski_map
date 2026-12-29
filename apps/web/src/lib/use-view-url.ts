import { useEffect, useState } from "react";
import { type Coord, resolvePlace, type Suggestion } from "@/lib/api";
import { mirrorUrl } from "@/lib/back-close";
import { hotelOf, savedStore } from "@/lib/saved-places";
import { readImportHash } from "@/lib/saved-share";
import {
  type MapMode,
  parseViewState,
  type RankOptions,
  serializeViewState,
} from "@/lib/url-state";
import {
  originIdOf,
  restoreTrip,
  selectedResortOf,
  type Trip,
} from "@/lib/use-trip";
import { guide } from "@/lib/village";

/** A link's place ids, resolved: the village guide's own places locally, the rest by the API. */
async function resolveLinkPlaces(
  ids: { id: string; at: Coord | null }[],
): Promise<Suggestion[]> {
  const found = await Promise.all(
    ids.map(
      ({ id, at }) =>
        guide.find((g) => g.id === id) ??
        resolvePlace(id, at).catch(() => null),
    ),
  );
  return found.filter((p): p is Suggestion => p !== null);
}

/**
 * The link holds the trip: restore it once on load (or start from My hotel), then mirror
 * every change back into the URL. Returns whether the link has been read.
 */
export function useViewUrl({
  trip,
  rankOptions,
  setRankOptions,
  setImportCode,
  view: mapMode,
  setView,
  area,
  setArea,
  japan,
  setJapan,
}: {
  trip: Trip;
  rankOptions: RankOptions;
  setRankOptions: (rank: RankOptions) => void;
  /** a shared list in the fragment (`#import=…`) waiting to be confirmed */
  setImportCode: (code: string | null) => void;
  /** table or field, when picked by hand */
  view: MapMode | null;
  setView: (view: MapMode | null) => void;
  /** the resort the table is close up on */
  area: string | null;
  setArea: (resortId: string | null) => void;
  /** the resort outside the valley whose card is open */
  japan: string | null;
  setJapan: (resortId: string | null) => void;
}) {
  const { origin, mode, point, filledStops, stopsKey } = trip;
  const selectedResortId = selectedResortOf(trip);
  // `ready` is state (not a ref) so the first URL write happens on a render that
  // already holds the restored values; with a ref, StrictMode's double-mount
  // would overwrite the shared URL with defaults before it is read again.
  const [ready, setReady] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on load
  useEffect(() => {
    const view = parseViewState(window.location.search);
    const hotel = hotelOf(savedStore.getSnapshot());
    trip.restore(view, hotel);
    // the link opens at once with coordinate labels; real names follow when they resolve
    const ids = [
      view.originId ? { id: view.originId, at: view.origin } : null,
      view.pointId ? { id: view.pointId, at: view.point } : null,
    ].filter((x) => x !== null);
    if (ids.length > 0) {
      void resolveLinkPlaces(ids).then((places) => {
        if (places.length > 0) trip.nameFromLink(view, places);
      });
    }
    setImportCode(readImportHash(window.location.hash));
    setRankOptions(view.rank);
    // a start is for the field map, a region for the table, and a resort elsewhere is on the
    // flat map unless the link says otherwise
    setView(
      view.view ??
        (view.japan
          ? "field"
          : view.area && restoreTrip(view, hotel).origin
            ? "table"
            : null),
    );
    setJapan(view.japan);
    setArea(view.area);
    setReady(true);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: stopsKey stands for the stops' content
  useEffect(() => {
    if (!ready) return;
    const search = serializeViewState({
      origin,
      mode,
      resortId: selectedResortId,
      rank: rankOptions,
      point: point?.coord ?? null,
      stops: filledStops.map((s) => s.coord),
      originId: originIdOf(trip),
      pointId: point?.id ?? null,
      view: mapMode,
      area,
      japan,
    });
    mirrorUrl(search);
  }, [
    ready,
    origin,
    mode,
    selectedResortId,
    rankOptions,
    point,
    stopsKey,
    trip.originSource,
    mapMode,
    area,
    japan,
  ]);
  return ready;
}

/**
 * Bridges WebMCP `control_map` / `reset_map_view` calls into `MapShell`'s
 * React state, computing human-readable `MapStateDiff[]` and capturing an exact
 * snapshot for one-click Undo.
 */

import type { MapLayers } from "@/components/MapControls";
import type { PanelMode } from "@/components/ModePanel";
import type { Coord, Resort } from "@/lib/api";
import type { Projection } from "@/lib/projection";
import { hotelOf, savedStore } from "@/lib/saved-places";
import {
  DEFAULT_RANK,
  type MapMode,
  type RankOptions,
  serializeViewState,
} from "@/lib/url-state";
import type { TripEvent } from "@/lib/use-trip";
import type {
  ControlMapPatch,
  LiveMapContextSnapshot,
  LiveMapController,
} from "@/lib/webmcp/tools";
import type { MapStateDiff } from "@/lib/webmcp/trace";

export type MapShellHandles = {
  // Current state snapshot inputs
  origin: Coord | null;
  originName: string | null;
  originId: string | null;
  mode: PanelMode;
  selectedResortId: string | null;
  japanResortId: string | null;
  destinationPoint: {
    coord: Coord;
    name: string | null;
    id: string | null;
  } | null;
  rankOptions: RankOptions;
  mapView: MapMode;
  pickedView: MapMode | null;
  area: string | null;
  projection: Projection | null;
  layers: MapLayers;
  departAt: string;
  freeOnly: boolean;
  resorts: readonly Resort[];

  // State mutators
  edit: (event: TripEvent) => void;
  setRankOptions: (rank: RankOptions) => void;
  setPickedView: (view: MapMode | null) => void;
  setArea: (area: string | null) => void;
  setJapanArea: (id: string | null) => void;
  setJapanOpen: (id: string | null) => void;
  setProjection: (p: Projection | null) => void;
  changeLayers: (change: Partial<MapLayers>) => void;
  setDepartAt: (at: string) => void;
  setFreeOnly: (free: boolean) => void;
  setFlyTo: (coord: Coord | null) => void;
  setExplorePlace: (place: null) => void;
  setSavedOpen: (open: boolean) => void;
  setRouteSetup: (open: boolean) => void;
  setShowNight: (night: boolean) => void;
  setFolded: (folded: boolean) => void;
  openResortCard: (id: string) => void;
  openJapanCard: (id: string) => void;
  dropPin: (coord: Coord, name: string | null, id: string | null) => void;
  closeCard: () => void;
  frameValley: () => void;
};

function labelCoord(c: { coord: Coord; name: string | null } | null): string {
  if (!c) return "None";
  return c.name ?? `${c.coord.lat.toFixed(4)}, ${c.coord.lng.toFixed(4)}`;
}

function buildSnapshot(h: MapShellHandles): LiveMapContextSnapshot {
  return {
    origin: h.origin
      ? { coord: h.origin, name: h.originName, id: h.originId }
      : null,
    mode: h.mode,
    resortId: h.selectedResortId,
    japanResortId: h.japanResortId,
    destinationPoint: h.destinationPoint,
    rank: { ...h.rankOptions },
    view: h.mapView,
    area: h.area,
    projection: h.projection,
    layers: {
      bus: h.layers.bus,
      lifts: h.layers.lifts,
      cams: h.layers.cams,
    },
    departAt: h.departAt,
    freeOnly: h.freeOnly,
    resorts: h.resorts,
  };
}

function shareUrlOf(snap: LiveMapContextSnapshot): string {
  const search = serializeViewState({
    origin: snap.origin?.coord ?? null,
    mode: snap.mode,
    resortId: snap.resortId,
    rank: snap.rank,
    point: snap.destinationPoint?.coord ?? null,
    stops: [],
    originId: snap.origin?.id ?? null,
    pointId: snap.destinationPoint?.id ?? null,
    view: snap.view,
    area: snap.area,
    japan: snap.japanResortId,
  });
  const base =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://jp-ski-map.vercel.app";
  return `${base}/${search}`;
}

export function createMapShellController(
  getHandles: () => MapShellHandles,
): LiveMapController {
  function captureUndo(): () => void {
    const prev = getHandles();
    const snap = {
      origin: prev.origin,
      originName: prev.originName,
      originId: prev.originId,
      mode: prev.mode,
      resortId: prev.selectedResortId,
      japanResortId: prev.japanResortId,
      destinationPoint: prev.destinationPoint,
      rankOptions: { ...prev.rankOptions },
      pickedView: prev.pickedView,
      area: prev.area,
      projection: prev.projection,
      layers: { ...prev.layers },
      departAt: prev.departAt,
      freeOnly: prev.freeOnly,
    };

    return () => {
      const h = getHandles();
      h.closeCard();
      h.setExplorePlace(null);
      h.setSavedOpen(false);
      h.setRouteSetup(false);
      h.edit({ type: "tripCancelled" });
      if (snap.origin) {
        h.edit({
          type: "startSet",
          start: {
            by: "pin",
            pin: {
              coord: snap.origin,
              name: snap.originName,
              id: snap.originId,
            },
          },
        });
      }
      h.edit({ type: "modeChanged", mode: snap.mode });
      if (snap.destinationPoint) {
        h.edit({
          type: "pointChosen",
          point: snap.destinationPoint,
        });
      } else if (snap.resortId) {
        h.edit({ type: "resortChosen", id: snap.resortId });
      }
      h.setRankOptions(snap.rankOptions);
      h.setPickedView(snap.pickedView);
      h.setArea(snap.area);
      h.setJapanArea(null);
      h.setJapanOpen(snap.japanResortId);
      if (snap.japanResortId) h.openJapanCard(snap.japanResortId);
      h.setProjection(snap.projection);
      h.changeLayers(snap.layers);
      h.setDepartAt(snap.departAt);
      h.setFreeOnly(snap.freeOnly);
      if (!snap.origin && !snap.resortId && !snap.japanResortId) {
        h.frameValley();
      }
    };
  }

  return {
    getContext: () => buildSnapshot(getHandles()),

    applyControl: (patch: ControlMapPatch) => {
      const h = getHandles();
      const before = buildSnapshot(h);
      const undo = captureUndo();
      const diff: MapStateDiff[] = [];

      // Close competing overlays so the user immediately sees the requested map update
      h.setExplorePlace(null);
      h.setSavedOpen(false);
      h.setShowNight(false);

      let nextOrigin = before.origin;
      if (patch.useMyHotel) {
        const hotel = hotelOf(savedStore.getSnapshot());
        if (hotel) {
          h.edit({ type: "startSet", start: { by: "saved", place: hotel } });
          h.setFlyTo(hotel.coord);
          nextOrigin = {
            coord: hotel.coord,
            name: hotel.name,
            id: hotel.id,
          };
          diff.push({
            field: "Start",
            before: labelCoord(before.origin),
            after: `My hotel · ${hotel.name}`,
          });
        }
      } else if (patch.origin === null) {
        if (before.origin) {
          h.edit({ type: "startCleared" });
          nextOrigin = null;
          diff.push({
            field: "Start",
            before: labelCoord(before.origin),
            after: "Cleared",
          });
        }
      } else if (patch.origin) {
        const pin = {
          coord: { lat: patch.origin.lat, lng: patch.origin.lng },
          name: patch.origin.name ?? null,
          id: patch.origin.id ?? null,
        };
        h.edit({ type: "startSet", start: { by: "pin", pin } });
        h.setFlyTo(pin.coord);
        nextOrigin = pin;
        diff.push({
          field: "Start",
          before: labelCoord(before.origin),
          after: labelCoord(pin),
        });
      }

      let nextMode = before.mode;
      if (patch.mode && patch.mode !== before.mode) {
        h.edit({ type: "modeChanged", mode: patch.mode });
        nextMode = patch.mode;
        diff.push({
          field: "Mode",
          before: before.mode,
          after: patch.mode,
        });
      }

      let nextResortId = before.resortId;
      let nextDest = before.destinationPoint;
      let nextJapan = before.japanResortId;

      if (patch.japanResortId) {
        h.closeCard();
        h.setArea(null);
        h.setJapanOpen(patch.japanResortId);
        h.openJapanCard(patch.japanResortId);
        if (patch.view === "table") {
          h.setPickedView("table");
        } else {
          h.setPickedView("field");
        }
        nextJapan = patch.japanResortId;
        diff.push({
          field: "Japan resort",
          before: before.japanResortId ?? "None",
          after: patch.japanResortId,
        });
      } else if (patch.japanResortId === null && before.japanResortId) {
        h.setJapanArea(null);
        h.setJapanOpen(null);
        h.closeCard();
        nextJapan = null;
        diff.push({
          field: "Japan resort",
          before: before.japanResortId,
          after: "Closed",
        });
      }

      if (patch.destination) {
        const dest = {
          coord: { lat: patch.destination.lat, lng: patch.destination.lng },
          name: patch.destination.name ?? null,
          id: patch.destination.id ?? null,
        };
        h.edit({ type: "pointChosen", point: dest });
        h.setFlyTo(dest.coord);
        nextDest = dest;
        nextResortId = null;
        diff.push({
          field: "Destination",
          before:
            labelCoord(before.destinationPoint) || before.resortId || "None",
          after: labelCoord(dest),
        });
      } else if (patch.resortId) {
        if (nextOrigin) {
          h.edit({ type: "resortChosen", id: patch.resortId });
          h.setFolded(false);
        } else {
          h.openResortCard(patch.resortId);
        }
        nextResortId = patch.resortId;
        nextDest = null;
        diff.push({
          field: "Resort",
          before: before.resortId ?? "None",
          after: patch.resortId,
        });
      } else if (patch.resortId === null && before.resortId) {
        h.edit({ type: "destinationCleared" });
        h.closeCard();
        nextResortId = null;
        diff.push({
          field: "Resort",
          before: before.resortId,
          after: "Cleared",
        });
      }

      if (patch.pin) {
        const coord = { lat: patch.pin.lat, lng: patch.pin.lng };
        h.dropPin(coord, patch.pin.name ?? null, patch.pin.id ?? null);
        h.setFlyTo(coord);
        diff.push({
          field: "Pin",
          before: "None",
          after:
            patch.pin.name ??
            `${coord.lat.toFixed(4)}, ${coord.lng.toFixed(4)}`,
        });
      } else if (patch.pin === null) {
        h.closeCard();
      }

      const nextRank: RankOptions = {
        sort: patch.sort ?? before.rank.sort,
        maxWalkMin:
          patch.maxWalkMin !== undefined
            ? patch.maxWalkMin
            : before.rank.maxWalkMin,
        nightSkiing:
          patch.nightSkiing !== undefined
            ? patch.nightSkiing
            : before.rank.nightSkiing,
        hvPass:
          patch.hakubaValleyPass !== undefined
            ? patch.hakubaValleyPass
            : before.rank.hvPass,
      };
      if (
        nextRank.sort !== before.rank.sort ||
        nextRank.maxWalkMin !== before.rank.maxWalkMin ||
        nextRank.nightSkiing !== before.rank.nightSkiing ||
        nextRank.hvPass !== before.rank.hvPass
      ) {
        h.setRankOptions(nextRank);
        if (nextRank.sort !== before.rank.sort) {
          diff.push({
            field: "Sort",
            before: before.rank.sort,
            after: nextRank.sort,
          });
        }
        if (nextRank.nightSkiing !== before.rank.nightSkiing) {
          diff.push({
            field: "Night skiing",
            before: before.rank.nightSkiing ? "On" : "Off",
            after: nextRank.nightSkiing ? "On" : "Off",
          });
        }
        if (nextRank.hvPass !== before.rank.hvPass) {
          diff.push({
            field: "Hakuba Valley Pass",
            before: before.rank.hvPass ? "On" : "Off",
            after: nextRank.hvPass ? "On" : "Off",
          });
        }
        if (nextRank.maxWalkMin !== before.rank.maxWalkMin) {
          diff.push({
            field: "Max walk",
            before:
              before.rank.maxWalkMin != null
                ? `${before.rank.maxWalkMin} min`
                : "Any",
            after:
              nextRank.maxWalkMin != null
                ? `${nextRank.maxWalkMin} min`
                : "Any",
          });
        }
      }

      let nextView = before.view;
      if (patch.view && patch.view !== before.view) {
        h.setPickedView(patch.view);
        nextView = patch.view;
        diff.push({
          field: "Map view",
          before: before.view === "table" ? "3D Table" : "2D Field",
          after: patch.view === "table" ? "3D Table" : "2D Field",
        });
      }

      let nextArea = before.area;
      if (patch.area !== undefined && patch.area !== before.area) {
        if (patch.area) {
          h.setPickedView("table");
          nextView = "table";
          h.setArea(patch.area);
          h.openResortCard(patch.area);
        } else {
          h.setArea(null);
          h.frameValley();
        }
        nextArea = patch.area;
        diff.push({
          field: "3D Area",
          before: before.area ?? "Whole valley",
          after: patch.area ?? "Whole valley",
        });
      }

      let nextProjection = before.projection;
      if (
        patch.projection !== undefined &&
        patch.projection !== before.projection
      ) {
        if (patch.projection) {
          h.setPickedView("table");
          nextView = "table";
        }
        h.setProjection(patch.projection);
        nextProjection = patch.projection;
        diff.push({
          field: "3D Layer",
          before: before.projection ?? "Off",
          after: patch.projection ?? "Off",
        });
      }

      const layerPatch: Partial<MapLayers> = {};
      if (
        typeof patch.busLines === "boolean" &&
        patch.busLines !== before.layers.bus
      ) {
        layerPatch.bus = patch.busLines;
        diff.push({
          field: "Bus lines",
          before: before.layers.bus ? "On" : "Off",
          after: patch.busLines ? "On" : "Off",
        });
      }
      if (
        typeof patch.cams === "boolean" &&
        patch.cams !== before.layers.cams
      ) {
        layerPatch.cams = patch.cams;
        diff.push({
          field: "Webcams",
          before: before.layers.cams ? "On" : "Off",
          after: patch.cams ? "On" : "Off",
        });
      }
      if (Object.keys(layerPatch).length > 0) h.changeLayers(layerPatch);

      let nextDepartAt = before.departAt;
      if (patch.departAt && patch.departAt !== before.departAt) {
        h.setDepartAt(patch.departAt);
        h.edit({ type: "departureChanged" });
        nextDepartAt = patch.departAt;
        diff.push({
          field: "Departure",
          before: before.departAt,
          after: patch.departAt,
        });
      }

      let nextFreeOnly = before.freeOnly;
      if (
        typeof patch.freeOnly === "boolean" &&
        patch.freeOnly !== before.freeOnly
      ) {
        h.setFreeOnly(patch.freeOnly);
        nextFreeOnly = patch.freeOnly;
        diff.push({
          field: "Free shuttles only",
          before: before.freeOnly ? "On" : "Off",
          after: patch.freeOnly ? "On" : "Off",
        });
      }

      const current: LiveMapContextSnapshot = {
        ...before,
        origin: nextOrigin,
        mode: nextMode,
        resortId: nextResortId,
        japanResortId: nextJapan,
        destinationPoint: nextDest,
        rank: nextRank,
        view: nextView,
        area: nextArea,
        projection: nextProjection,
        layers: {
          bus: layerPatch.bus ?? before.layers.bus,
          lifts: before.layers.lifts,
          cams: layerPatch.cams ?? before.layers.cams,
        },
        departAt: nextDepartAt,
        freeOnly: nextFreeOnly,
      };

      return {
        diff,
        undo,
        shareUrl: shareUrlOf(current),
        current,
      };
    },

    resetView: (keepOrigin: boolean) => {
      const h = getHandles();
      const before = buildSnapshot(h);
      const undo = captureUndo();
      const diff: MapStateDiff[] = [];

      h.closeCard();
      h.setExplorePlace(null);
      h.setSavedOpen(false);
      h.setRouteSetup(false);
      h.setArea(null);
      h.setJapanArea(null);
      h.setJapanOpen(null);
      h.setProjection(null);
      h.setPickedView(null);
      h.setRankOptions(DEFAULT_RANK);

      if (keepOrigin) {
        if (before.resortId || before.destinationPoint) {
          h.edit({ type: "destinationCleared" });
          diff.push({
            field: "Destination",
            before: before.resortId ?? labelCoord(before.destinationPoint),
            after: "Cleared",
          });
        }
      } else {
        h.edit({ type: "tripCancelled" });
        if (before.origin) {
          diff.push({
            field: "Start",
            before: labelCoord(before.origin),
            after: "Cleared",
          });
        }
        if (before.resortId || before.destinationPoint) {
          diff.push({
            field: "Destination",
            before: before.resortId ?? labelCoord(before.destinationPoint),
            after: "Cleared",
          });
        }
      }

      if (before.projection) {
        diff.push({
          field: "3D Layer",
          before: before.projection,
          after: "Off",
        });
      }
      if (before.area || before.japanResortId) {
        diff.push({
          field: "Focus",
          before: before.area ?? before.japanResortId ?? "",
          after: "Whole Hakuba Valley",
        });
      }
      h.frameValley();

      const current: LiveMapContextSnapshot = {
        ...before,
        origin: keepOrigin ? before.origin : null,
        resortId: null,
        japanResortId: null,
        destinationPoint: null,
        rank: DEFAULT_RANK,
        view: keepOrigin && before.origin ? "field" : "table",
        area: null,
        projection: null,
      };

      return {
        diff,
        undo,
        shareUrl: shareUrlOf(current),
        current,
      };
    },
  };
}

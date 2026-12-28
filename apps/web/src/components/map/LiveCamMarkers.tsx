import { Marker } from "react-map-gl/maplibre";
import type { Resort } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/**
 * Merged live-camera pins per resort (one pin per resort even with multiple feeds)
 * so mobile viewports stay uncluttered. Anchored below the resort chip.
 */
export function LiveCamMarkers({
  resorts,
  visible,
  selectedResortId,
  piloting,
  onSelectCam,
}: {
  resorts: Resort[];
  visible: boolean;
  selectedResortId: string | null;
  piloting: boolean;
  onSelectCam: (resortId: string) => void;
}) {
  const { t, placeName } = useI18n();
  if (!visible || piloting) return null;

  return resorts
    .filter((r) => (r.liveCameras?.length ?? 0) > 0)
    .map((r) => {
      const point = r.accessPoints[0];
      const count = r.liveCameras?.length ?? 0;
      const selected = r.id === selectedResortId;

      return (
        <Marker
          key={`cam-${r.id}`}
          latitude={point.coord.lat}
          longitude={point.coord.lng}
          anchor="top"
          offset={[0, 6]}
          style={{ zIndex: selected ? 4 : 3 }}
          onClick={(e) => {
            e.originalEvent.stopPropagation();
            onSelectCam(r.id);
          }}
        >
          <button
            type="button"
            aria-label={t.liveCamsAt(placeName(r.name), count)}
            aria-pressed={selected}
            data-cam-marker={r.id}
            className={`relative flex min-h-[30px] items-center gap-1 rounded-full border border-white px-2 py-0.5 text-xs font-medium shadow-[0_1px_4px_rgb(60_64_67/0.45)] after:absolute after:-inset-2 after:content-[''] ${
              selected
                ? "bg-amber-600 text-white"
                : "bg-slate-900/90 text-white"
            }`}
          >
            <span aria-hidden="true">📹</span>
            {count > 1 && <span className="tabular-nums">{count}</span>}
          </button>
        </Marker>
      );
    });
}

import { Marker } from "react-map-gl/maplibre";
import { useI18n } from "@/lib/i18n";
import type { BlockLabel } from "@/lib/use-japan-table";

/** The resorts on another resort's 3D block: the name and the depth it reports. */
export function BlockLabels({
  labels,
  openId,
  onSelect,
}: {
  labels: BlockLabel[];
  /** the resort whose card is open */
  openId: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  return labels.map(({ id, name, depth, at }) => (
    <Marker
      key={id}
      latitude={at.lat}
      longitude={at.lng}
      anchor="bottom"
      onClick={(e) => {
        e.originalEvent.stopPropagation();
        onSelect(id);
      }}
    >
      <button
        type="button"
        data-resort-marker={`jp:${id}`}
        aria-pressed={id === openId}
        aria-label={[name, depth && `${t.snowReportedDepth} ${depth} cm`]
          .filter(Boolean)
          .join(", ")}
        className="resort-label flex items-center gap-1.5 rounded-full border border-white bg-card px-2.5 py-1.5 text-left text-[13px] text-ink aria-pressed:bg-primary aria-pressed:text-primary-foreground"
      >
        <span className="font-semibold leading-tight">{name}</span>
        {depth && id !== openId && (
          <span data-snow-badge="" className="font-bold tabular-nums">
            {depth} cm
          </span>
        )}
      </button>
    </Marker>
  ));
}

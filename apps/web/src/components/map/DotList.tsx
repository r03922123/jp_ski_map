import { cn } from "cn";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { useI18n } from "@/lib/i18n";
import type { ResortDot } from "@/lib/japan";
import { useForecastAhead } from "@/lib/use-japan";

/**
 * The dots of the flat map for the keyboard (SPEC-japan-resorts): MapLibre draws them on its
 * canvas, where nothing can hold the focus. One stop for Tab, seen only while it has the focus:
 * the resorts in view, north to south, with the one gone to ringed on the map. A menu, not a
 * listbox: a row opens a card, nothing stays chosen, and the page's listbox is the search's.
 */
export function DotList({
  map,
  dots,
  onActive,
  onSelect,
}: {
  /** undefined until there is one */
  map: MapRef | undefined;
  dots: ResortDot[];
  /** the dot gone to, or null once the list is left */
  onActive: (id: string | null) => void;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const ahead = useForecastAhead();
  const listId = useId();
  const active = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  // counts the views, so that the list is read again after each move
  const [moves, setMoves] = useState(0);
  useEffect(() => {
    if (!map) return;
    const moved = () => setMoves((n) => n + 1);
    map.on("moveend", moved);
    return () => void map.off("moveend", moved);
  }, [map]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `moves` stands for the map's bounds
  const inView = useMemo(() => {
    const bounds = map?.getBounds();
    if (!bounds) return [];
    return dots
      .filter((d) => bounds.contains(d.geometry.coordinates))
      .sort((a, b) => b.geometry.coordinates[1] - a.geometry.coordinates[1]);
  }, [dots, map, moves]);
  const at = inView.findIndex((d) => d.properties.id === activeId);

  const go = (to: number) => {
    const id =
      inView[Math.min(inView.length - 1, Math.max(0, to))]?.properties.id ??
      null;
    setActiveId(id);
    onActive(id);
    ahead(id);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: when another one is gone to
  useEffect(() => {
    if (held) active.current?.scrollIntoView?.({ block: "nearest" });
  }, [activeId, held]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const to = {
      ArrowDown: at + 1,
      ArrowRight: at + 1,
      ArrowUp: at - 1,
      ArrowLeft: at - 1,
      PageDown: at + 10,
      PageUp: at - 10,
      Home: 0,
      End: inView.length - 1,
    }[e.key];
    if (to !== undefined) go(to);
    else if ((e.key === "Enter" || e.key === " ") && at >= 0)
      onSelect(inView[at].properties.id);
    else return;
    e.preventDefault();
    e.stopPropagation(); // the map would move under the list
  };

  return (
    <div
      role="menu"
      tabIndex={0}
      data-dot-list
      aria-label={t.resortsInView}
      aria-activedescendant={at >= 0 ? `${listId}-${at}` : undefined}
      onFocus={() => {
        setHeld(true);
        if (at < 0) go(0);
        else onActive(activeId);
      }}
      onBlur={() => {
        setHeld(false);
        onActive(null);
      }}
      onKeyDown={onKeyDown}
      className={cn(
        held
          ? "surface absolute bottom-10 left-[max(0.75rem,var(--safe-left))] z-[6] max-h-56 w-72 overflow-y-auto rounded-xl p-1 md:left-[calc(27rem+var(--safe-left))]"
          : "sr-only",
      )}
    >
      {inView.map(({ properties: { id, name, depth, ski } }, i) => (
        // biome-ignore lint/a11y/useFocusableInteractive: the list holds the focus (aria-activedescendant)
        // biome-ignore lint/a11y/useKeyWithClickEvents: its keys are the list's
        <div
          key={id}
          id={`${listId}-${i}`}
          ref={i === at ? active : undefined}
          role="menuitem"
          data-active={i === at || undefined}
          onClick={() => onSelect(id)}
          className="flex items-baseline gap-2 rounded-lg px-3 py-2 text-sm text-slate-800 data-active:bg-primary data-active:text-primary-foreground"
        >
          <span className="flex-1 font-semibold">{name}</span>
          <span className="tabular-nums">
            {depth || (ski === "unknown" ? t.runsOpenUnknown : "—")}
          </span>
        </div>
      ))}
      {inView.length === 0 && (
        <p className="m-0 px-3 py-2 text-sm text-slate-800">
          {t.noResortsInView}
        </p>
      )}
    </div>
  );
}

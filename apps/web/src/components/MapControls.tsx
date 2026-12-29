import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import {
  BedDouble,
  BusFront,
  CableCar,
  Layers,
  LocateFixed,
  Map as MapIcon,
  Mountain,
  MountainSnow,
  Video,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Hero } from "@/components/HeroMarker";
import { LanguageToggle } from "@/components/LanguageToggle";
import { busMapQuery } from "@/lib/api";
import { useBackToClose } from "@/lib/back-close";
import { useI18n } from "@/lib/i18n";
import { PROJECTIONS, type Projection } from "@/lib/projection";

/** What the layers panel switches on the map. */
export type MapLayers = {
  /** the terrain's colours */
  style: string;
  bus: boolean;
  /** the one bus line drawn, or "" for all */
  routeFilter: string;
  lifts: boolean;
  cams: boolean;
  /** the hotel pins, which only the flat map has */
  hotels: boolean;
};

/** Whether the layers panel is open, and the button that opens it. */
export function useLayersMenu() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useBackToClose(open, () => setOpen(false));
  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  // the open menu lies over the search panel on a phone: a search closes it
  useEffect(() => {
    if (!open) return;
    const onFocus = (e: FocusEvent) => {
      if ((e.target as Element).matches("[role=combobox]")) setOpen(false);
    };
    // the topmost thing open, so its Escape comes before a card's or the folded panels'
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  return { open, setOpen, close, button };
}

const LAYER_BUTTON =
  "flex min-h-11 items-center justify-center gap-1 rounded-xl bg-slate-100 px-1 font-medium leading-tight [word-break:keep-all] aria-pressed:bg-primary aria-pressed:text-white";

/** A named row of the layers panel: three to a line on a phone's sheet, two in the pop-up. */
function LayerGroup({ name, children }: { name: string; children: ReactNode }) {
  return (
    <fieldset className="grid grid-cols-2 gap-1 max-md:[@media(min-height:480px)]:grid-cols-3">
      <legend className="mb-1 text-xs font-semibold">{name}</legend>
      {children}
    </fieldset>
  );
}

/** The column at the map's top right: layers, table or map, my location, language. */
export function MapControls({
  menu,
  layers,
  onLayers,
  in3D,
  projections = in3D ? PROJECTIONS : [],
  parchment = null,
  elsewhere = false,
  projection,
  onProjection,
  onLook,
  onSwitchView,
  awayFromHakuba,
  onJapan,
  locating,
  locateError,
  onLocate,
  quiet,
  headerRoom,
}: {
  menu: ReturnType<typeof useLayersMenu>;
  layers: MapLayers;
  onLayers: (change: Partial<MapLayers>) => void;
  in3D: boolean;
  /** what can be thrown onto the table that is up; none on the flat map */
  projections?: Projection[];
  /** the table is of a resort outside the valley */
  elsewhere?: boolean;
  /** the resort outside the valley whose own sheet the link opens */
  parchment?: string | null;
  projection: Projection | null;
  onProjection: (projection: Projection | null) => void;
  /** 3D or flat, in the layers panel */
  onLook: () => void;
  /** the table or the street map */
  onSwitchView: () => void;
  /** the flat map shows somewhere else: the button leads back */
  awayFromHakuba: boolean;
  /** all Japan's resorts, or back to the valley */
  onJapan: () => void;
  locating: boolean;
  locateError: string | null;
  onLocate: () => void;
  /** phones: the top gives up what can wait */
  quiet: boolean;
  /** the trip header's height, which the column hangs below */
  headerRoom: string;
}) {
  const { t } = useI18n();
  const network = useQuery({ ...busMapQuery, enabled: layers.bus });
  const routeIds = [
    ...new Set(
      network.data?.features.flatMap((f) =>
        f.properties.routeId ? [f.properties.routeId] : [],
      ) ?? [],
    ),
  ].sort();
  // lift lines and hotels are on from the start, so they are not counted
  const layerCount =
    Number(layers.bus) +
    Number(layers.cams) +
    Number(projection !== null && projections.includes(projection));
  return (
    // only the buttons take pointers: the rest of the column's box (the room beside the
    // narrower buttons) is map, which a touch there should pan or long-press
    // below 640 px of height the column reached the raised credits: a row under the trip
    // header, under it and the sheet (z-10), so their suggestion lists cover the row
    <div
      data-map-controls
      className={cn(
        "pointer-events-none fixed top-[calc(1rem+var(--safe-top)+var(--trip-header-height))] [&>*]:pointer-events-auto right-[max(0.625rem,var(--safe-right))] flex flex-col items-end gap-2 max-md:[@media(max-height:479px)]:right-[calc(3.5rem+var(--safe-right))] max-md:[@media(max-height:639px)]:flex-row max-md:[@media(max-height:639px)]:flex-wrap max-md:[@media(max-height:639px)]:justify-end max-md:[@media(max-height:639px)]:max-w-[calc(100vw-1.25rem)] md:top-[calc(1rem+var(--safe-top))] md:right-[max(1rem,var(--safe-right))]",
        // an open menu may reach down over a short phone's sheet (z-10) and card (z-30)
        menu.open ? "z-[5] max-md:z-[35]" : "z-[5]",
      )}
      style={{ "--trip-header-height": headerRoom } as CSSProperties}
    >
      <div
        // v1.38: only a picture, so on a short phone it gives its place to the map
        className="surface pointer-events-none! grid size-11 place-items-center rounded-full max-md:[@media(max-height:759px)]:hidden"
        data-rider-badge=""
      >
        <Hero pose="idle" alt={t.riderAvatar} scale={1.5} />
      </div>
      {/* v1.38: on a phone the map's buttons are one strip (globals.css) */}
      <div data-map-buttons className={cn("relative", menu.open && "z-10")}>
        <button
          type="button"
          className="surface relative grid size-11 place-items-center rounded-full text-slate-800"
          ref={menu.button}
          aria-label={t.mapLayers}
          aria-expanded={menu.open}
          aria-describedby={layerCount ? "layer-count" : undefined}
          onClick={() => menu.setOpen(!menu.open)}
        >
          {layers.bus && layers.routeFilter ? (
            <span className="font-bold text-sm text-primary">
              {layers.routeFilter.toUpperCase()}
            </span>
          ) : (
            <Layers size={21} aria-hidden />
          )}
          {layerCount > 0 ? (
            <>
              <span
                aria-hidden
                data-layer-count
                className="absolute -top-1 -right-1 grid size-[18px] place-items-center rounded-full bg-primary text-[11px] font-bold leading-none text-white ring-2 ring-white"
              >
                {layerCount}
              </span>
              <span id="layer-count" hidden>
                {t.layersOn(layerCount)}
              </span>
            </>
          ) : (
            !(layers.lifts && layers.hotels) && (
              <span className="absolute top-0 right-0 size-3 rounded-full bg-primary ring-2 ring-white" />
            )
          )}
        </button>
        {menu.open && (
          // T11: a sheet from the bottom edge on an upright phone, else a pop-up by the
          // button. Only the middle scrolls: the language on the foot is always in sight
          <fieldset
            data-layers-panel
            className="surface absolute top-0 right-13 max-md:[@media(max-height:479px)]:top-13 [@media(max-height:479px)]:top-13 [@media(max-height:479px)]:right-0 flex w-72 max-w-[calc(100vw-5rem)] flex-col rounded-2xl text-sm max-h-[calc(100dvh-var(--trip-header-height)-var(--safe-top)-5.5rem)] md:max-h-[calc(100dvh-var(--safe-top)-5.5rem)] md:[@media(min-height:480px)]:max-h-[min(36rem,calc(100dvh-8rem))]"
          >
            <legend className="sr-only">{t.mapLayers}</legend>
            <div className="grid min-h-0 gap-2 overflow-auto overscroll-contain p-3">
              {projections.length > 0 && (
                <LayerGroup name={t.projection}>
                  {projections.map((p) => (
                    <button
                      type="button"
                      key={p}
                      aria-pressed={projection === p}
                      data-projection={p}
                      onClick={() => {
                        onProjection(projection === p ? null : p);
                        menu.close();
                      }}
                      className={LAYER_BUTTON}
                    >
                      {elsewhere && p === "lifts"
                        ? t.runsOpenNow
                        : t.projections[p]}
                    </button>
                  ))}
                </LayerGroup>
              )}
              <LayerGroup name={t.onTheMap}>
                {[
                  {
                    id: "bus",
                    label: t.busLines,
                    Icon: BusFront,
                    active: layers.bus,
                    run: () => onLayers({ bus: !layers.bus }),
                  },
                  {
                    id: "lifts",
                    label: t.liftLines,
                    Icon: CableCar,
                    active: layers.lifts,
                    run: () => onLayers({ lifts: !layers.lifts }),
                  },
                  {
                    id: "cams",
                    label: t.cams,
                    Icon: Video,
                    active: layers.cams,
                    run: () => onLayers({ cams: !layers.cams }),
                  },
                  ...(in3D
                    ? []
                    : [
                        {
                          id: "hotels",
                          label: t.hotelPins,
                          Icon: BedDouble,
                          active: layers.hotels,
                          run: () => onLayers({ hotels: !layers.hotels }),
                        },
                      ]),
                ].map(({ id, label, active, run, Icon }) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={active}
                    onClick={run}
                    // on the sheet the icon is over the word: 320 px holds the Japanese
                    className={cn(
                      LAYER_BUTTON,
                      "max-md:[@media(min-height:480px)]:flex-col max-md:[@media(min-height:480px)]:gap-0.5 max-md:[@media(min-height:480px)]:text-xs",
                    )}
                  >
                    <Icon size={16} aria-hidden className="shrink-0" />
                    {label}
                  </button>
                ))}
                {layers.bus && (
                  <label className="col-span-full text-xs font-semibold">
                    {t.shuttleRoute}
                    <select
                      className="block w-full rounded-lg border px-2 text-sm min-h-11"
                      value={layers.routeFilter}
                      onChange={(e) =>
                        onLayers({ routeFilter: e.target.value })
                      }
                    >
                      <option value="">{t.allRoutes}</option>
                      {routeIds.map((id) => (
                        <option key={id} value={id}>
                          {id.toUpperCase()}
                        </option>
                      ))}
                    </select>
                    {layers.routeFilter && (
                      <span className="text-muted-foreground font-normal">
                        {t.allStopPinsVisible}
                      </span>
                    )}
                  </label>
                )}
              </LayerGroup>
              <LayerGroup name={t.mapLook}>
                <div className="col-span-full flex gap-1 max-md:flex-row md:flex-col">
                  <button
                    type="button"
                    aria-pressed={in3D}
                    data-3d-toggle
                    onClick={onLook}
                    className={cn(LAYER_BUTTON, "max-md:w-20")}
                  >
                    <Mountain size={16} aria-hidden />
                    {t.view3D}
                  </button>
                  <div className="flex flex-1 rounded-xl bg-slate-100">
                    {(["Alpine", "Relief", "Sport"] as const).map((name) => (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={layers.style === name}
                        onClick={() => onLayers({ style: name })}
                        className="min-h-11 flex-1 rounded-xl text-xs font-semibold aria-pressed:bg-white aria-pressed:text-primary"
                      >
                        {t.mapStyles[name]}
                      </button>
                    ))}
                  </div>
                </div>
              </LayerGroup>
              <div className="grid grid-cols-2 gap-2">
                <a
                  href="/cameras"
                  className="flex min-h-11 items-center justify-center rounded-xl bg-slate-100 text-sm font-semibold text-primary"
                >
                  {t.cameras}
                </a>
                <a
                  href="/offline"
                  className="flex min-h-11 items-center justify-center rounded-xl bg-slate-100 text-sm font-semibold text-primary"
                >
                  {t.offlinePack}
                </a>
              </div>
            </div>
            {/* the open menu would lie over the toggle under the buttons, so it takes it in */}
            <div className="flex shrink-0 items-center justify-between gap-2 whitespace-nowrap border-t px-3 py-1.5">
              <button
                type="button"
                onClick={menu.close}
                className="min-h-11 rounded-full px-3 font-semibold"
              >
                {t.closeWord}
              </button>
              {/* side by side on the sheet, where they fit; the pop-up has room for one beside the languages */}
              <div className="flex flex-col max-md:[@media(min-height:480px)]:flex-row max-md:[@media(min-height:480px)]:flex-wrap max-md:[@media(min-height:480px)]:gap-x-4">
                {/* a whole page load: that page keeps no map or trip of this one */}
                <a
                  href={
                    parchment
                      ? `/parchment?resort=jp:${parchment}`
                      : "/parchment"
                  }
                  className="flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-2"
                >
                  {t.parchmentMap}
                </a>
                <a
                  href="/changelog"
                  className="flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-2"
                >
                  {t.changelog}
                </a>
              </div>
              <LanguageToggle compact />
            </div>
          </fieldset>
        )}
        <button
          type="button"
          data-view-switch={in3D ? "table" : "field"}
          aria-label={in3D ? t.toField : t.toTable}
          onClick={onSwitchView}
          className="surface flex size-11 flex-col items-center justify-center rounded-full text-[10px] font-semibold leading-none text-slate-800"
        >
          {in3D ? (
            <MapIcon size={18} aria-hidden />
          ) : (
            <Mountain size={18} aria-hidden />
          )}
          {in3D ? t.viewField : t.viewTable}
        </button>
        <button
          type="button"
          data-japan-switch={awayFromHakuba ? "hakuba" : "japan"}
          aria-label={awayFromHakuba ? t.toHakuba : t.toJapan}
          onClick={onJapan}
          className={cn(
            "surface flex size-11 flex-col items-center justify-center rounded-full text-[10px] font-semibold leading-none text-slate-800",
            // a small phone's table has its way back in the same row: the flat map has room
            in3D && "[@media(max-width:399px)_and_(max-height:639px)]:hidden",
          )}
        >
          <MountainSnow size={18} aria-hidden />
          {awayFromHakuba ? t.viewHakuba : t.viewJapan}
        </button>
        <button
          type="button"
          aria-label={t.useMyLocation}
          disabled={locating}
          onClick={onLocate}
          className="flex size-11 items-center justify-center rounded-full border border-border bg-card/95 text-card-foreground shadow-md backdrop-blur-sm transition-colors hover:bg-card disabled:opacity-60"
        >
          <LocateFixed aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div
        // beside an upright phone's strip, not under it: the home sheet starts there
        data-language
        className={cn(
          "flex max-md:[@media(min-height:640px)]:absolute max-md:[@media(min-height:640px)]:top-0 max-md:[@media(min-height:640px)]:right-13",
          quiet && "max-md:hidden",
          menu.open && "hidden",
        )}
      >
        <LanguageToggle compact />
      </div>
      {locateError && (
        // its own line, also where the buttons are a row
        <div
          data-locate-error
          className="pointer-events-none! flex w-full justify-end"
        >
          <output className="max-w-44 rounded-lg border bg-card/95 px-2.5 py-1 text-right text-xs text-destructive shadow-md">
            {locateError}
          </output>
        </div>
      )}
    </div>
  );
}

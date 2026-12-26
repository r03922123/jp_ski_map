"use client";

import { ArrowUpDown, Plus, X } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { Hero } from "@/components/HeroMarker";
import { PixelSprite } from "@/components/PixelSprite";
import { ICONS } from "@/lib/game/sprites";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** A row's place on the rail: a fixed width, so both boxes come out the same length. */
function RailStop({
  stop,
  children,
}: {
  stop: "from" | "to";
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <span
      aria-hidden="true"
      data-trip-rail={stop}
      className="relative flex w-6 shrink-0 flex-col items-center justify-center"
    >
      {children}
      <span className="text-[10px] leading-3 text-muted-foreground">
        {stop === "from" ? t.from : t.to}
      </span>
      {stop === "from" && (
        <span className="absolute top-full left-1/2 flex -translate-x-1/2 flex-col gap-0.5 pt-1">
          <i className="size-[3px] rounded-full bg-muted-foreground" />
          <i className="size-[3px] rounded-full bg-muted-foreground" />
          <i className="size-[3px] rounded-full bg-muted-foreground" />
        </span>
      )}
    </span>
  );
}

/**
 * The top card's shape (SPEC-web-app v1.13). Layout only: the boxes and buttons come in
 * as slots. The From box keeps its place in the tree in both shapes, so going from one
 * bar to two moves it without remounting it (rule 9).
 */
export function TripCard({
  ref,
  twoBars,
  from,
  to,
  swap,
  onClose,
  saved,
  saveDestination,
  startOffers,
  placeCard,
  hidePlaceCardOnPhone = false,
  planRoute,
  categories,
}: {
  ref?: Ref<HTMLDivElement>;
  twoBars: boolean;
  planRoute?: ReactNode;
  from: ReactNode;
  to: ReactNode;
  swap: ReactNode;
  onClose?: () => void;
  saved: ReactNode;
  /** ☆ beside the To box (v1.18) */
  saveDestination: ReactNode;
  /** under two bars while From is empty */
  startOffers?: ReactNode;
  /** under the one bar once there is a start (v1.13 rule 2) */
  placeCard: ReactNode;
  /** a card is open at the bottom: one place at a time (v1.38) */
  hidePlaceCardOnPhone?: boolean;
  /** full-width category chips row under the single search bar */
  categories?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div
      ref={ref}
      tabIndex={ref ? -1 : undefined}
      className="flex flex-col gap-2 outline-none"
    >
      <div className="group/bar flex min-w-0 flex-1 items-center gap-2">
        {/* v1.27: a 2 px gap, as Google's two rows sit together */}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-1">
            {twoBars && (
              <RailStop stop="from">
                <Hero pose="idle" alt="" scale={1} />
              </RailStop>
            )}
            <div className="min-w-0 flex-1">{from}</div>
            {/* v1.18: ★ keeps the place it has in the one-bar card */}
            {twoBars && <TrailingSlot>{saved}</TrailingSlot>}
          </div>
          {twoBars && (
            <div className="flex items-center gap-1">
              <RailStop stop="to">
                <PixelSprite id="flag" sprite={ICONS.flag} alt="" scale={1} />
              </RailStop>
              <div className="min-w-0 flex-1">{to}</div>
              <TrailingSlot>{saveDestination}</TrailingSlot>
            </div>
          )}
        </div>
        {twoBars ? (
          <div className="flex shrink-0 flex-col items-center gap-0.5">
            {onClose && (
              <button
                type="button"
                aria-label={t.closeDirections}
                className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={onClose}
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
            {swap}
          </div>
        ) : (
          <>
            {planRoute}
            {saved}
          </>
        )}
      </div>
      {twoBars && startOffers}
      {!twoBars && categories}
      {!twoBars && placeCard && (
        <div className={hidePlaceCardOnPhone ? "max-md:hidden" : undefined}>
          {placeCard}
        </div>
      )}
    </div>
  );
}

/** One width for ★ and ☆ beside the boxes, so From and To come out the same length. */
function TrailingSlot({ children }: { children: ReactNode }) {
  return <div className="flex w-11 shrink-0 justify-center">{children}</div>;
}

/** ⊕ above the sheet's Trip list (v1.18): opens an empty stop box, as Google's "Add stop" does. */
export function AddDestinationButton({
  ref,
  onClick,
}: {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      ref={ref}
      type="button"
      className="flex items-center gap-1 rounded-full px-2 py-1 text-sm font-medium text-primary hover:bg-muted"
      onClick={onClick}
    >
      <Plus aria-hidden="true" className="size-4" /> {t.addDestination}
    </button>
  );
}

/** ⇅ beside the boxes: back to the lodging in one tap (SPEC-web-app v1.10). */
export function SwapButton({
  disabled,
  onClick,
}: {
  disabled: boolean;
  onClick: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-label={t.swapEndpoints}
      disabled={disabled}
      className="flex size-11 shrink-0 items-center justify-center rounded-full border bg-background shadow-sm hover:bg-muted disabled:opacity-40"
      onClick={onClick}
    >
      <ArrowUpDown aria-hidden="true" className="size-4" />
    </button>
  );
}

/** ★ Saved: opens the Saved panel in place of the trip lists, and closes it again. */
export function SavedButton({
  open,
  compact = false,
  onClick,
}: {
  open: boolean;
  /** icon only, in the two-row card's 44 px slot (v1.18) */
  compact?: boolean;
  onClick: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-label={t.savedPlaces}
      aria-pressed={open}
      className={cn(
        "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border bg-background text-xs font-medium shadow-sm hover:bg-muted aria-pressed:bg-amber-50",
        compact ? "w-11" : "px-3",
      )}
      onClick={onClick}
    >
      <span aria-hidden="true" className="text-amber-500">
        ★
      </span>
      <span className={compact ? "sr-only" : "max-md:sr-only"}>{t.saved}</span>
    </button>
  );
}

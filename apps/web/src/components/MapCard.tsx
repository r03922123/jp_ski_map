"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The card for something picked on the map: a dropped pin, a run or a lift. Google slides
 * a sheet up over the directions for a dropped pin (docs/ux/behaviour-cards.md BC-A1):
 * title, a grey line saying what or where it is, then actions. On a phone it sits at the
 * bottom over the sheet; from `md` it sits on the map beside the side panel.
 */
export function MapCard({
  title,
  subtitle,
  onClose,
  children,
  focusOnOpen = false,
  sky,
  slope,
  full = false,
}: {
  title: string;
  subtitle: ReactNode;
  onClose: () => void;
  children?: ReactNode;
  /** opened from a button in a card it replaced: focus would otherwise fall to the page */
  focusOnOpen?: boolean;
  /** a resort's page: its title stands on a sky, over this (its numbers) */
  sky?: ReactNode;
  /** the ground below that sky; it draws the light end of the sky itself */
  slope?: ReactNode;
  /** phones: nearly the whole screen, not the half that leaves the map in view */
  full?: boolean;
}) {
  const { t } = useI18n();
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the card opens
  useEffect(() => {
    if (focusOnOpen) close.current?.focus();
  }, []);
  useEffect(() => {
    // Escape dismisses it, like the app's other pop-ups
    const onKey = (e: KeyboardEvent) => {
      // an Escape a dialog above it already handled (its Save list picker) is not ours
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (sky)
    return (
      <fieldset
        data-map-card
        data-full={full || undefined}
        aria-labelledby={titleId}
        // md: in the 380 px column, under the search box, so the map stays whole beside it
        className={cn(
          "surface fixed right-(--safe-right) bottom-0 left-(--safe-left) z-30 m-0 min-w-0 overflow-y-auto overscroll-contain rounded-t-[16px] border-0 p-0 pb-(--safe-bottom) text-ink",
          full
            ? "max-md:h-[92dvh]"
            : "max-md:max-h-[calc(52dvh+var(--safe-bottom))]",
          "md:top-[calc(1rem+var(--safe-top)+var(--trip-header-height))] md:right-auto md:bottom-auto md:left-[calc(1rem+var(--safe-left))] md:max-h-[calc(100dvh-5rem-var(--safe-top)-var(--safe-bottom)-var(--trip-header-height))] xl:max-h-[calc(100dvh-3.75rem-var(--safe-top)-var(--safe-bottom)-var(--trip-header-height))] md:w-[380px] md:rounded-[16px] md:pb-0",
        )}
      >
        <div className="relative bg-linear-to-b from-[#0d2c5a] to-[#2a63a5] text-white">
          <div className="px-5 pt-4 pr-16">
            <h2 id={titleId} className="m-0 text-xl leading-tight font-bold">
              {title}
            </h2>
            <div className="text-[13px] text-on-sky">{subtitle}</div>
          </div>
          <button
            type="button"
            ref={close}
            aria-label={t.closeWord}
            onClick={onClose}
            className="absolute top-2 right-2 grid size-12 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
          {sky}
        </div>
        {slope}
        {children}
      </fieldset>
    );
  return (
    // data-map-card: the map frames a picked run clear of this card (SPEC-ski-runs v1.5)
    <fieldset
      // "plain": over the table it is dark glass (globals.css); a resort's has its own sky
      data-map-card="plain"
      aria-labelledby={titleId}
      className="surface fixed right-(--safe-right) bottom-0 left-(--safe-left) z-30 max-h-[75dvh] overflow-y-auto m-0 flex min-w-0 flex-col gap-2 rounded-t-[16px] border-0 px-4 pt-3 pb-[calc(0.75rem+var(--safe-bottom))] md:bottom-[calc(1rem+var(--safe-bottom))] md:right-[calc(1rem+var(--safe-right))] md:left-[calc(26rem+var(--safe-left))] md:max-w-96 md:rounded-[16px] md:pb-3"
    >
      {/* a heading, not a <legend>: WebKit draws even a floated legend on the top edge,
          above the card. It names the card, so ✕ stays outside it */}
      <h2
        id={titleId}
        className="m-0 pr-10 text-lg leading-tight font-semibold"
      >
        {title}
      </h2>
      <button
        type="button"
        ref={close}
        aria-label={t.closeWord}
        onClick={onClose}
        className="absolute top-2.5 right-3 flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:bg-muted/70"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
      <div className="-mt-1 text-sm text-muted-foreground">{subtitle}</div>
      {children}
    </fieldset>
  );
}

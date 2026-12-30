"use client";

import { cn } from "cn";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useI18n } from "@/lib/i18n";

const DRAG_THRESHOLD_PX = 30;
const SWIPE_CLICK_MS = 400;

/** Phones' resting heights (SPEC-web-app v1.17): 84 px, 40dvh, nearly full. */
type SheetState = "low" | "collapsed" | "expanded";
const stepDown = (s: SheetState): SheetState =>
  s === "expanded" ? "collapsed" : "low";
const stepUp = (s: SheetState): SheetState =>
  s === "low" ? "collapsed" : "expanded";

/** Bottom sheet on phones (low / collapsed / expanded), floating card from `md` up. */
export function BottomSheet({
  label,
  header,
  onHeaderResize,
  collapseKey,
  revealKey,
  raiseKey,
  lowered = false,
  hiddenOnPhone = false,
  slim = false,
  home = false,
  pill = false,
  initialState = "collapsed",
  children,
}: {
  label: string;
  header?: ReactNode;
  onHeaderResize?: (height: number) => void;
  collapseKey?: string;
  revealKey?: string;
  raiseKey?: string;
  /** The home sheet steps down to its lowest while the table is the thing to look at; from
   * `md` up it is a small card then. */
  lowered?: boolean;
  hiddenOnPhone?: boolean;
  slim?: boolean;
  /** the "right now" screen: 18, 52 and 92% of the screen, a stage of content each */
  home?: boolean;
  /** phones: the header is a search pill floating on the map, not a card */
  pill?: boolean;
  initialState?: SheetState;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<SheetState>(
    lowered ? "low" : initialState,
  );
  const expanded = state === "expanded";
  // v1.23 (BC-L2): from md up the side card can be slid out, as Google Maps' side panel
  const [panelHidden, setPanelHidden] = useState(false);
  const sectionId = useId();
  const headerRef = useRef<HTMLDivElement>(null);
  const hasHeader = Boolean(header);
  useLayoutEffect(() => {
    const element = headerRef.current;
    if (!hasHeader || !element || !onHeaderResize) return;
    const measure = () =>
      onHeaderResize(element.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element, { box: "border-box" });
    return () => observer.disconnect();
  }, [hasHeader, onHeaderResize]);
  const lastCollapseKey = useRef(collapseKey);
  useEffect(() => {
    if (collapseKey === lastCollapseKey.current) return;
    lastCollapseKey.current = collapseKey;
    setState("collapsed");
    setPanelHidden(false);
  }, [collapseKey]);
  const lastRevealKey = useRef(revealKey);
  useEffect(() => {
    if (revealKey === lastRevealKey.current) return;
    lastRevealKey.current = revealKey;
    if (revealKey) {
      setState("collapsed");
      setPanelHidden(false);
    }
  }, [revealKey]);
  const lastRaiseKey = useRef(raiseKey);
  useEffect(() => {
    if (raiseKey === lastRaiseKey.current) return;
    lastRaiseKey.current = raiseKey;
    setState((s) => (s === "low" ? "collapsed" : s));
    // Saved or an imported list opens inside the card: a collapsed one comes back
    setPanelHidden(false);
  }, [raiseKey]);
  const wasLowered = useRef(lowered);
  useEffect(() => {
    if (lowered === wasLowered.current) return;
    wasLowered.current = lowered;
    setState((s) => (lowered ? "low" : s === "low" ? "collapsed" : s));
  }, [lowered]);
  const dragStartY = useRef<number | null>(null);
  // a mouse drag still sends a click afterwards; it must not undo the swipe. (A moving
  // touch on Android sends none, so the swipe acts on pointerup, not on click.)
  const swipedAt = useRef(Number.NEGATIVE_INFINITY);
  const sectionRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hiddenOnPhone) return;
    setState("collapsed");
    // focus left in the hidden body (the ✕ that cleared the start) would drop to <body>
    if (bodyRef.current?.contains(document.activeElement))
      headerRef.current?.focus();
  }, [hiddenOnPhone]);

  // the ETA row sticks to the bottom only while it is below the fold: a sheet collapsed
  // after scrolling past it would show steps, not ETA and Start (T77). Any screen: a
  // route that appears (slim turns on) also scrolls back to its answer (bug F)
  useEffect(() => {
    const body = bodyRef.current;
    if (!((slim || state === "low") && !expanded && body)) return;
    body.scrollTop = 0;
    // focus below the answer (the resort card just picked) is now out of view: it moves
    // to the answer, which a screen reader then reads. Above it (a mode tab) it stays
    const answer = body.querySelector<HTMLElement>("[data-sheet-answer]");
    const active = document.activeElement;
    if (
      answer &&
      active &&
      body.contains(active) &&
      answer.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING
    )
      answer.focus({ preventScroll: true });
  }, [slim, state, expanded]);

  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  // T79: iPhone Safari took a downward drag on a sheet whose list was at its top as
  // pull-to-refresh (overscroll-behavior does not stop it there: WebKit bug 275947), and
  // an upward swipe on the collapsed sheet bounced the page instead of expanding it.
  // Like a UIKit sheet (prefersScrollingExpandsWhenScrolledToEdge) and Vaul's shouldDrag,
  // the sheet owns a drag down from a list at its top, and a drag up while collapsed.
  // Who owns it is decided when the touch starts and on its first move, so a flick that
  // scrolls the list to its top stays a scroll. React's touch handlers are passive, so
  // these are native listeners that may preventDefault.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    let gesture: {
      startY: number;
      lastY: number;
      mayOwnDown: boolean;
      mayOwnUp: boolean;
      owned: boolean | null; // null until the first move picks a direction
      // the top card (phones) keeps Safari's pull away but doesn't resize the sheet
      resizes: boolean;
    } | null = null;
    const onStart = (e: TouchEvent) => {
      // from md up the sheet is a side card with no heights to step through (a tablet)
      if (window.matchMedia?.("(width >= 48rem)").matches) {
        gesture = null;
        return;
      }
      const target = e.target as Element;
      if (target.closest("[data-touch-exempt]")) {
        gesture = null; // the handle has its own swipe
        return;
      }
      const body = bodyRef.current;
      const inBody = body?.contains(target) ?? false;
      // the top card's suggestion list scrolls like the body: its own drags, except a pull
      // down from its top (kept from Safari's pull-to-refresh, T79)
      const list = headerRef.current?.contains(target)
        ? target.closest<HTMLElement>("[role=listbox]")
        : null;
      const y = e.touches[0].clientY;
      gesture = {
        startY: y,
        lastY: y,
        mayOwnDown: list
          ? list.scrollTop <= 0
          : !inBody || (body?.scrollTop ?? 0) <= 0,
        mayOwnUp: list ? false : !expandedRef.current,
        owned: null,
        resizes: !(headerRef.current?.contains(target) ?? false),
      };
    };
    const onMove = (e: TouchEvent) => {
      if (!gesture) return;
      gesture.lastY = e.touches[0].clientY;
      const dy = gesture.lastY - gesture.startY;
      if (gesture.owned === null && dy !== 0)
        gesture.owned = dy > 0 ? gesture.mayOwnDown : gesture.mayOwnUp;
      if (gesture.owned && e.cancelable) e.preventDefault();
    };
    const onEnd = () => {
      if (gesture?.owned && gesture.resizes) {
        const dy = gesture.lastY - gesture.startY;
        if (dy > DRAG_THRESHOLD_PX) setState(stepDown);
        else if (dy < -DRAG_THRESHOLD_PX) setState(stepUp);
      }
      gesture = null;
    };
    const onCancel = () => {
      gesture = null;
    };
    section.addEventListener("touchstart", onStart, { passive: true });
    section.addEventListener("touchmove", onMove, { passive: false });
    section.addEventListener("touchend", onEnd);
    section.addEventListener("touchcancel", onCancel);
    return () => {
      section.removeEventListener("touchstart", onStart);
      section.removeEventListener("touchmove", onMove);
      section.removeEventListener("touchend", onEnd);
      section.removeEventListener("touchcancel", onCancel);
    };
  }, []);

  function onHandlePointerUp(clientY: number) {
    const start = dragStartY.current;
    dragStartY.current = null;
    if (start === null) return;
    const dy = clientY - start;
    if (Math.abs(dy) <= DRAG_THRESHOLD_PX) return; // a tap: its click toggles
    setState(dy < 0 ? stepUp : stepDown);
    swipedAt.current = performance.now();
  }

  function onHandleClick() {
    if (performance.now() - swipedAt.current < SWIPE_CLICK_MS) return;
    // tap or keyboard: collapsed <-> expanded; a low sheet comes back to collapsed
    setState((s) => (s === "collapsed" ? "expanded" : "collapsed"));
  }

  return (
    <section
      ref={sectionRef}
      id={sectionId}
      aria-label={label}
      data-sheet
      data-state={state}
      data-phone-hidden={hiddenOnPhone || undefined}
      data-slim={slim || undefined}
      data-home={home || undefined}
      data-pill={pill || undefined}
      data-panel={panelHidden ? "hidden" : undefined}
      // v1.22: on phones the sheet sits on the bottom edge, as in Google Maps; its padding
      // keeps the content above the home bar, and each height adds that padding back
      className={cn(
        "group/sheet surface rounded-t-[16px] md:rounded-[16px] fixed right-(--safe-right) bottom-0 left-(--safe-left) pb-(--safe-bottom) outline-none z-10 flex flex-col transition-[height,translate,visibility] duration-200 motion-reduce:transition-none",
        // expanded: never up under the trip card on top (118 px since v1.27's slimmer card, or 136 on a landscape
        // phone, where 120 px overestimates the 106 px card), so the handle stays
        // reachable. 48 px more leaves a strip of map: an open stop box says "tap the map"
        state === "low"
          ? // v1.17: the 22 px handle and the first row (with a route, its 61 px ETA row), +1
            home
            ? "h-[calc(max(18dvh,112px)+var(--safe-bottom))]"
            : "h-[calc(84px+var(--safe-bottom))]"
          : home
            ? expanded
              ? "h-[calc(92dvh-var(--safe-top))]"
              : // a phone on its side keeps room for the map's credits above
                "h-[calc(52dvh+var(--safe-bottom))] max-md:[@media(max-height:479px)]:h-[calc(40dvh+var(--safe-bottom))]"
            : expanded
              ? "h-[min(calc(80dvh+var(--safe-bottom)),calc(100dvh-166px-var(--safe-top)))] max-md:[@media(max-height:479px)]:h-[min(calc(80dvh+var(--safe-bottom)),calc(100dvh-136px))]"
              : slim
                ? // the 22 px handle and the 61 px sticky ETA row (its 44 px Start, py-2 and border), +1
                  "h-[calc(40dvh+var(--safe-bottom))] max-md:[@media(max-height:479px)]:h-[calc(84px+var(--safe-bottom))]"
                : "h-[calc(40dvh+var(--safe-bottom))]",
        "md:absolute md:inset-x-auto md:bottom-auto md:pb-0 md:top-[calc(1rem+var(--safe-top))] md:left-[calc(1rem+var(--safe-left))] md:h-auto md:max-h-[calc(100dvh-5rem-var(--safe-top)-var(--safe-bottom))] xl:max-h-[calc(100dvh-3.75rem-var(--safe-top)-var(--safe-bottom))] md:w-[380px]",
        lowered &&
          state === "low" &&
          // a searched place's card in the header (no pill) needs its own room
          (pill
            ? "md:max-h-[236px] xl:max-h-[236px]"
            : "md:max-h-[336px] xl:max-h-[336px]"),
        // invisible, not unmounted: the header inside stays visible, and taps reach the map
        hiddenOnPhone && "max-md:invisible",
        // out past the window's left edge; invisible so Tab skips it. The toggle stays visible
        panelHidden &&
          // its right edge rests on the safe-area line, so the tab beside it clears a notch
          "md:invisible md:-translate-x-[calc(100%+1rem)]",
      )}
    >
      <button
        type="button"
        aria-label={expanded ? t.collapseDirections : t.expandDirections}
        aria-expanded={expanded}
        // the bar is thin to save the sheet's height; its hit area reaches up over the
        // map edge, so the target is 44 px tall (T75)
        data-touch-exempt
        className="relative flex touch-none justify-center py-2 before:absolute before:inset-x-0 before:-top-[22px] before:h-[22px] md:hidden"
        onPointerDown={(e) => {
          dragStartY.current = e.clientY;
          // keep getting the pointer when the finger leaves the thin handle
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerUp={(e) => onHandlePointerUp(e.clientY)}
        onPointerCancel={() => {
          dragStartY.current = null;
        }}
        onClick={onHandleClick}
        // T2: the three heights without a swipe (keyboard, switch control)
        aria-keyshortcuts="ArrowUp ArrowDown"
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          setState(e.key === "ArrowUp" ? stepUp : stepDown);
        }}
      >
        <span className="h-1.5 w-10 rounded-full bg-muted-foreground/40" />
      </button>
      {header && (
        // phones: fixed to the top of the screen (the sheet has no transform, so `fixed`
        // is relative to the viewport); its suggestions drop over the map, so focusing it
        // doesn't grow the sheet (v1.9 rule 5). md: back in the side card's flow
        <div
          ref={headerRef}
          data-trip-header
          // where focus goes when the hidden sheet body held it (the effect above)
          tabIndex={-1}
          className={cn(
            // full, the home sheet covers the search pill
            home && expanded ? "max-md:invisible" : "max-md:visible",
            "fixed top-[calc(0.5rem+var(--safe-top))] right-[max(0.5rem,var(--safe-right))] left-[max(0.5rem,var(--safe-left))] z-20 outline-none md:relative md:inset-auto md:top-auto md:px-4 md:pt-4 md:pb-3",
          )}
        >
          <div className="surface rounded-[16px] p-1 md:contents">{header}</div>
        </div>
      )}
      <div
        ref={bodyRef}
        data-sheet-body
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 pb-4",
          // the sticky ETA row sits on the bar's bottom edge, the rest scrolled behind it
          slim && !expanded && "max-md:[@media(max-height:479px)]:pb-0",
          slim && state === "low" && "max-md:pb-0",
        )}
        // a search box down here (a trip stop) needs room for its suggestions. Only a box
        // you type in: a tapped checkbox or date field that grew the sheet moved out from
        // under the finger, and the tap was lost (v1.9)
        onFocusCapture={(e) => {
          const t = e.target;
          if (
            t instanceof HTMLTextAreaElement ||
            (t instanceof HTMLInputElement &&
              (t.type === "search" || t.type === "text"))
          )
            setState("expanded");
        }}
      >
        {children}
      </div>
      {lowered && (
        <button
          type="button"
          aria-expanded={state !== "low"}
          className="hidden min-h-9 shrink-0 items-center justify-center border-t text-[13px] font-semibold md:flex"
          onClick={() => setState((s) => (s === "low" ? "collapsed" : "low"))}
        >
          {state === "low" ? t.showAllToday : t.showLess}
        </button>
      )}
      {/* last in the card: the search box stays the first Tab stop (T78); absolute, so its
          place on screen doesn't change */}
      <button
        type="button"
        aria-label={panelHidden ? t.expandSidePanel : t.collapseSidePanel}
        aria-expanded={!panelHidden}
        aria-controls={sectionId}
        // just outside the card's right edge (past its 4 px frame), so a touch screen's 44 px
        // minimum grows it outward, not over the card
        className="surface visible absolute top-1/2 left-full rounded-r-lg hidden h-12 w-6 -translate-y-1/2 items-center justify-center text-sm md:flex"
        onClick={() => setPanelHidden((h) => !h)}
      >
        <span aria-hidden>{panelHidden ? "▸" : "◂"}</span>
      </button>
    </section>
  );
}

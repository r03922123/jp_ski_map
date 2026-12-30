"use client";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowLeft, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ApiError,
  type Coord,
  fetchSuggestions,
  type SearchCategory,
  type Suggestion,
} from "@/lib/api";
import { useCoarsePointer } from "@/lib/device";
import { type Messages, useI18n } from "@/lib/i18n";
import { japanIdOf } from "@/lib/japan";
import { shownName } from "@/lib/place-name";
import { loadRecent, rememberRecent } from "@/lib/recent-searches";
import { savedMatches, useSaved } from "@/lib/saved-places";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useForecastAhead } from "@/lib/use-japan";

import { findGuide } from "@/lib/village";

const DEBOUNCE_MS = 150; // the index answers in milliseconds, so keep up with typing

const ICONS: Record<Suggestion["kind"], string> = {
  resort: "⛷",
  stop: "🚏",
  lodging: "🏨",
  place: "📍",
};

/** The name with its matched span in bold, like Google's suggestions. */
function Highlighted({
  name,
  match,
}: {
  name: string;
  match: Suggestion["match"];
}) {
  if (!match || match[0] < 0 || match[1] <= match[0]) return <>{name}</>;
  const [a, b] = match;
  return (
    <>
      {name.slice(0, a)}
      <b>{name.slice(a, b)}</b>
      {name.slice(b)}
    </>
  );
}

/** "Café · 120 m" in the page's language; savedMatches already words a saved place's. */
function detailText(s: Suggestion, t: Messages): string | null {
  if (!s.detail || s.source === "saved") return s.detail;
  return s.detail
    .split(" · ")
    .map((part) => t.placeTypes[part] ?? part)
    .join(" · ");
}

function Row({ s }: { s: Suggestion }) {
  const { t } = useI18n();
  const icon =
    s.source === "saved"
      ? s.detail?.startsWith(t.chipMyHotel)
        ? "🏨"
        : "★"
      : (ICONS[s.kind] ?? "📍");
  return (
    <span className="flex items-start gap-2">
      <span
        aria-hidden="true"
        className={`mt-0.5 w-5 text-center ${s.source === "saved" ? "text-amber-500" : ""}`}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="line-clamp-2 break-words font-medium leading-snug">
          <Highlighted name={s.name} match={s.match} />
          {s.nameJa && s.nameJa !== s.name && (
            <span className="ml-1.5 font-normal text-muted-foreground">
              {s.nameJa}
            </span>
          )}
        </span>
        {s.detail && (
          <span className="line-clamp-1 break-words text-xs text-muted-foreground">
            {detailText(s, t)}
          </span>
        )}
      </span>
    </span>
  );
}

/** The category chips: one row, in the top card or leading the search panel. */
export function CategoryChips({
  category,
  onChange,
  className,
}: {
  category: SearchCategory | null;
  onChange: (next: SearchCategory | null) => void;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <fieldset
      aria-label={t.categoriesLabel}
      data-search-categories
      className={cn(
        "m-0 flex gap-1 overflow-x-auto border-0 p-0 pb-0.5",
        className,
      )}
    >
      {(
        [
          ["resorts", t.catResorts],
          ["stops", t.catStops],
          ["food", t.catFood],
          ["stays", t.catStays],
          ["onsen", t.catOnsen],
        ] as const
      ).map(([slug, label]) => (
        <button
          key={slug}
          type="button"
          aria-pressed={category === slug}
          data-category-chip={slug}
          // the search box keeps its focus, and its list stays open
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange(category === slug ? null : slug)}
          className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
            category === slug
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background/95 text-foreground hover:bg-muted"
          }`}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}

const onPhone = () => window.matchMedia?.("(width < 48rem)").matches ?? false;

/**
 * Search-as-you-type over our own place index (hotels, stops, resorts),
 * with Photon behind it and pasted Google Maps links handled by the API.
 */
export function SearchBox({
  onSelect,
  onClear,
  near = null,
  label,
  labelId,
  ariaLabel = "Search hotel or place",
  placeholder = "Search or paste a Maps link",
  clearLabel = "Clear starting point",
  alwaysClearable = false,
  autoFocus = false,
  disabled = false,
  restoreOnBlur = false,
  searchIcon = false,
  categoriesInPanel = false,
  category: controlledCategory,
  onCategoryChange,
  japan = false,
  wrapWhileEditing = false,
}: {
  onSelect: (place: Suggestion) => void;
  /** The ✕ button: the text is cleared and the starting point should be dropped. */
  onClear?: () => void;
  /** Map centre: nearer places rank first. */
  near?: Coord | null;
  /** Text the app puts in the box when it sets the origin itself (e.g. My hotel). */
  label?: string | null;
  /** What the label names: two places may share a name, and the box's text is set for each. */
  labelId?: string | null;
  /** The box's accessible name (default: the starting-point search). */
  ariaLabel?: string;
  placeholder?: string;
  /** Accessible name of the ✕ button. */
  clearLabel?: string;
  /** Show ✕ even while the box is empty (a stop box: ✕ removes the stop). */
  alwaysClearable?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  /**
   * Typing is a draft (BC-T1): leaving the box (blur, Escape) without a pick puts `label`
   * back, so the box never disagrees with the map.
   */
  restoreOnBlur?: boolean;
  /** A magnifier inside the box: the one bar shows it, the two bars have the rail. */
  searchIcon?: boolean;
  /** Phones: the category chips lead the open search panel, for when their own row is folded. */
  categoriesInPanel?: boolean;
  /** Controlled category filter when chips are rendered outside the input container. */
  category?: SearchCategory | null;
  onCategoryChange?: (next: SearchCategory | null) => void;
  /** the resorts outside the valley too: only to look at, for no trip starts or ends there */
  japan?: boolean;
  /** Route-panel From/To boxes wrap while focused so long names don't clip mid-edit. */
  wrapWhileEditing?: boolean;
}) {
  const { locale, t } = useI18n();
  const touch = useCoarsePointer();
  const [original, setOriginal] = useState("");
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [internalCategory, setInternalCategory] =
    useState<SearchCategory | null>(null);
  const category =
    controlledCategory !== undefined ? controlledCategory : internalCategory;
  const setCategory = (next: SearchCategory | null) => {
    setInternalCategory(next);
    onCategoryChange?.(next);
  };
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  useEffect(() => {
    if (controlledCategory) setOpen(true);
    // the chip opened the list without focusing the box: without the chip, nothing holds it
    else if (
      controlledCategory === null &&
      document.activeElement !== inputRef.current
    )
      setOpen(false);
  }, [controlledCategory]);
  const [active, setActive] = useState(-1);
  const ahead = useForecastAhead();
  const [recent, setRecent] = useState<Suggestion[]>([]);
  // only typed text is a query: text the app puts in the box (a label, a pick) is not, or
  // every page with a destination would search for its name (found by the resilience
  // journey: a broken suggest endpoint crashed the page on load)
  const [typed, setTyped] = useState(false);
  const live = typed ? text.trim() : "";
  const query = useDebouncedValue(live, DEBOUNCE_MS);
  // the box says something the last request didn't ask: its rows answer the old text
  const settling = live !== query;
  const listId = useId();

  useEffect(() => setRecent(loadRecent()), []); // browser storage: client only
  // what the box last committed to (the app's label or the last pick): the draft rule
  // restores this, so a pick is never undone while the app catches up
  const committed = useRef(label ?? "");
  // biome-ignore lint/correctness/useExhaustiveDependencies: another place of the same name
  useEffect(() => {
    committed.current = label ?? "";
    // the name of the last pick can come late: it must not replace the next place being typed
    if (typed && document.activeElement === inputRef.current) return;
    setOriginal("");
    setTyped(false);
    if (label) setText(label);
    // a box that mirrors the app (the To box) empties when the app clears it
    else if (restoreOnBlur) setText("");
  }, [label, labelId, restoreOnBlur]);

  // a chip alone lists its nearest places: an empty query, not a search for its name
  const asking = live !== "" || category !== null;
  const results = useQuery({
    queryKey: ["suggest", query, near, category, japan],
    queryFn: async () => {
      if (!category) {
        const local = findGuide(query);
        if (local) return local;
      }
      if (japan) return fetchSuggestions(query, near, category, true);
      return category
        ? fetchSuggestions(query, near, category)
        : fetchSuggestions(query, near);
    },
    enabled: query !== "" || category !== null,
    // 503: the API spared Photon while someone typed fast; a second later it asks again
    retry: (tries, e) => tries < 1 && e instanceof ApiError && e.status === 503,
    retryDelay: 1200,
    staleTime: 60_000,
    // the map moved: the same question's rows stay up while the nearer ones load. New text
    // or another chip shows none, or Enter could pick a row of the old question
    placeholderData: (previous, last) =>
      last?.queryKey[1] === query &&
      last.queryKey[3] === category &&
      last.queryKey[4] === japan
        ? previous
        : undefined,
  });
  const found = settling ? undefined : results.data;
  const saved = useSaved();
  // Saved places first, like Google: instant (no request) and never listed twice.
  const savedRows = useMemo(
    () => (category ? [] : savedMatches(saved, live, t)),
    [saved, live, category, t],
  );
  const failed =
    !settling &&
    // offline the request waits, unsent: say so rather than show nothing
    (results.isError ||
      (results.isPaused && found === undefined && savedRows.length === 0));
  const savedIds = new Set(savedRows.map((s) => s.id));
  const notSaved = (s: Suggestion) => !savedIds.has(s.id);
  const suggestions = asking
    ? [...savedRows, ...(found ?? []).filter(notSaved)]
    : [];
  const recentRows = [
    ...savedRows,
    ...recent.filter((s) => notSaved(s) && (japan || japanIdOf(s.id) === null)),
  ];
  const showRecent = open && !asking && recentRows.length > 0;
  const showList =
    open && asking && (found !== undefined || savedRows.length > 0);
  const rows = showRecent ? recentRows : suggestions;
  // T2: the answer for this text is on its way
  const searching =
    open &&
    asking &&
    (settling || results.isFetching) &&
    found === undefined &&
    savedRows.length === 0;
  // T2: a Back action while the search surface is open, as in Google Maps
  const surfaceOpen = showList || showRecent || searching || (open && failed);

  const panelRef = useRef<HTMLDivElement>(null);
  // a chip nobody can see must not go on filtering: it goes when its row folds, and when the
  // panel that holds the chips closes
  const dropFoldedCategory = () => {
    if (categoriesInPanel && category && onPhone()) setCategory(null);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as the row folds
  useEffect(dropFoldedCategory, [categoriesInPanel]);

  function choose(s: Suggestion) {
    // committed first: on touch the blur() below runs the draft rule, which must keep the pick
    const name = shownName(s, locale, t);
    committed.current = name;
    onSelect(s);
    // a touch screen's keyboard would stay up over the results (the rows keep the box
    // focused while pressed): let go, as Google Maps does; a desktop keeps focus
    if (window.matchMedia?.("(pointer: coarse)").matches)
      inputRef.current?.blur();
    rememberRecent(s);
    setRecent(loadRecent());
    setOriginal("");
    setTyped(false);
    setText(name);
    setOpen(false);
    setActive(-1);
  }

  function restoreDraft() {
    dropFoldedCategory();
    setOriginal("");
    setTyped(false);
    setText(committed.current);
    setOpen(false);
    setActive(-1);
  }

  function leave() {
    if (restoreOnBlur) return restoreDraft();
    setOpen(false);
    setActive(-1);
  }

  // leave the search surface: the committed text comes back and the trip is untouched
  function goBack() {
    // blur first: on iOS a blur mid-composition commits the kana, and that change must not
    // land after the reset and reopen the list
    inputRef.current?.blur();
    dropFoldedCategory();
    setText(committed.current);
    setOriginal("");
    setTyped(false);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) {
    // Japanese input: Enter/Escape while composing confirm or cancel the kana→kanji
    // conversion; they are the input method's keys, not ours
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, rows.length - 1));
      ahead(rows[Math.min(active + 1, rows.length - 1)]?.id ?? null);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
      ahead(rows[Math.max(active - 1, 0)]?.id ?? null);
    } else if (e.key === "Enter") {
      // a wrapping textarea must never insert a newline in a search box
      if (wrapWhileEditing) e.preventDefault();
      if (
        open &&
        rows.length > 0 &&
        // only an explicit choice: typed text (Enter = its top suggestion) or a row
        // highlighted with the arrows; never the top recent of a box nobody typed in
        (live.length > 0 || active >= 0)
      ) {
        e.preventDefault();
        choose(rows[Math.max(active, 0)]);
      }
    } else if (e.key === "Escape") {
      if (restoreOnBlur) {
        // A native search input also clears itself on Escape unless prevented.
        e.preventDefault();
        restoreDraft();
      } else setOpen(false);
    }
  }

  const sharedFieldProps = {
    // Form-filling extensions tag search inputs (e.g. data-sharkid) before hydration.
    suppressHydrationWarning: true,
    autoCorrect: "off",
    autoCapitalize: "none",
    spellCheck: false,
    disabled,
    role: "combobox" as const,
    "aria-label": ariaLabel,
    // biome-ignore lint/a11y/noAutofocus: a new stop box takes focus, as in Google Maps
    autoFocus,
    "aria-expanded": showList || showRecent,
    "aria-controls": listId,
    "aria-autocomplete": "list" as const,
    "aria-activedescendant": active >= 0 ? `${listId}-${active}` : undefined,
    placeholder,
    value: text,
    onChange: (
      e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      const replacement =
        (e.nativeEvent as InputEvent).inputType === "insertReplacementText";
      setOriginal(replacement && typed && live ? text : "");
      setTyped(true);
      const next = wrapWhileEditing
        ? e.target.value.replace(/[\r\n]+/g, " ")
        : e.target.value;
      setText(next);
      setOpen(true);
      setActive(-1);
    },
    onFocus: () => {
      setFocused(true);
      setOpen(true);
    },
    // leaving the box closes its list, as Google's does (BC-T1). The list's mousedown
    // keeps focus, so a pick never blurs first; on touch, choose() blurs after
    // onSelect and its own setText(s.name) wins
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      // typing scrolled a long text to its end; at rest it is read from its start
      e.currentTarget.scrollLeft = 0;
      e.currentTarget.scrollTop = 0;
      setFocused(false);
      // Tab onto a chip in the panel is still in the search
      if (panelRef.current?.contains(e.relatedTarget)) return;
      leave();
    },
    onKeyDown,
  };

  const padX = `${text ? "pr-10" : "pr-2"} ${surfaceOpen || searchIcon ? "pl-9" : "pl-4"}`;

  return (
    <div className="relative">
      {wrapWhileEditing ? (
        <div className="grid">
          {focused && (
            <div
              aria-hidden="true"
              data-box-sizer
              className={cn(
                "pointer-events-none invisible col-start-1 row-start-1 w-full whitespace-pre-wrap break-words rounded-full border py-2 text-sm leading-5",
                padX,
              )}
            >
              {`${text || " "}\u200b`}
            </div>
          )}
          <textarea
            ref={inputRef as React.RefObject<HTMLTextAreaElement | null>}
            rows={1}
            enterKeyHint="search"
            {...sharedFieldProps}
            // the hint has a colour of its own: Tailwind's default is half of the text's, and the
            // text at rest is transparent (the two-line copy below shows it)
            className={cn(
              "peer col-start-1 row-start-1 w-full resize-none overflow-hidden rounded-full border bg-background py-2 text-sm leading-5 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring placeholder:text-muted-foreground not-focus:text-transparent",
              !focused && "h-[38px] whitespace-nowrap text-ellipsis",
              padX,
            )}
          />
        </div>
      ) : (
        <input
          ref={inputRef as React.RefObject<HTMLInputElement | null>}
          type="search"
          {...sharedFieldProps}
          // the hint has a colour of its own: Tailwind's default is half of the text's, and the
          // text at rest is transparent (the two-line copy below shows it)
          className={`peer w-full rounded-full border bg-background py-2 text-ellipsis ${padX} not-focus:text-transparent placeholder:text-muted-foreground text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden`}
        />
      )}
      {/* at rest a name too long for one line takes two, which an input cannot do */}
      {text && (
        <span
          aria-hidden="true"
          data-box-text
          className={cn(
            "pointer-events-none absolute inset-y-0 right-10 flex items-center text-sm",
            focused ? "hidden" : "peer-focus:hidden",
            surfaceOpen || searchIcon ? "left-9" : "left-4",
          )}
        >
          <span className="line-clamp-2 break-words leading-4">{text}</span>
        </span>
      )}
      {surfaceOpen ? (
        <button
          type="button"
          aria-label={t.back}
          // out of the Tab order: Escape is the keyboard path, and a Tab onto a button that
          // vanishes as the box blurs would drop focus to the page (review of #115)
          tabIndex={-1}
          // keep the input focused until the click: a blur would close the list first
          onMouseDown={(e) => e.preventDefault()}
          onClick={goBack}
          className="absolute inset-y-0 left-1 my-auto flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
        </button>
      ) : (
        searchIcon && (
          <Search
            aria-hidden="true"
            data-search-icon
            className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground"
          />
        )
      )}
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: hears focus leave the chips inside it
        <div
          ref={panelRef}
          className={cn(
            "absolute left-0 top-full z-20 mt-1 flex min-w-full max-w-[calc(100vw-1rem)] flex-col gap-1 sm:min-w-[26rem] sm:w-max",
            // the box is narrower than the screen: the chips need the top card's whole width
            categoriesInPanel && "max-md:w-[calc(100vw-1.5rem)] max-md:min-w-0",
          )}
          onBlur={(e) => {
            if (
              e.relatedTarget !== inputRef.current &&
              !e.currentTarget.contains(e.relatedTarget)
            )
              leave();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            // ours: an open card must not close on it too
            e.preventDefault();
            goBack();
          }}
        >
          {categoriesInPanel && (
            <CategoryChips
              category={category}
              onChange={(next) => {
                setCategory(next);
                setActive(-1);
                // the arrow keys pick a row from the box
                inputRef.current?.focus();
              }}
              className="rounded-xl bg-background p-1 shadow-lg md:hidden"
            />
          )}
          {original && live && (
            <button
              type="button"
              className="block w-full break-words rounded-xl border bg-background px-4 py-2 text-left text-sm shadow-lg"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setText(original);
                setOriginal("");
                setActive(-1);
                inputRef.current?.focus();
              }}
            >
              {t.restoreSpelling(original)}
            </button>
          )}
          {failed && (
            // in the panel, or the chips would lie over it on a phone
            <p
              role="alert"
              className="rounded-xl border bg-background px-4 py-2 text-sm text-destructive shadow-lg"
            >
              {t.searchUnavailable}
            </p>
          )}
          {searching && !failed && (
            <output className="block rounded-xl border bg-background px-4 py-2 text-sm text-muted-foreground shadow-lg">
              {t.searching}
            </output>
          )}
          {(showList || showRecent) && !failed && (
            <div
              id={listId}
              role="listbox"
              aria-label={
                showRecent
                  ? savedRows.length > 0
                    ? t.savedAndRecentPlaces
                    : t.recentSearches
                  : "Search results"
              }
              className="max-h-80 overflow-y-auto rounded-xl border bg-background py-1 shadow-lg"
              // keep input focus on any press in the list (a row, the heading, the padding):
              // a blur would close the list before the click lands
              onMouseDown={(e) => e.preventDefault()}
            >
              {showRecent && (
                <p className="px-4 pt-1 pb-0.5 text-xs text-muted-foreground">
                  {savedRows.length > 0 ? t.savedAndRecent : t.recent}
                </p>
              )}
              {rows.length === 0 ? (
                <p className="px-4 py-2 text-sm text-muted-foreground">
                  {touch ? t.noMatchesTouch : t.noMatches}
                </p>
              ) : (
                rows.map((s, i) => (
                  // Combobox pattern: focus stays in the input (aria-activedescendant),
                  // which owns the keyboard handling; options only take pointer clicks.
                  // biome-ignore lint/a11y/useKeyWithClickEvents: keys handled on the input
                  <div
                    key={s.id}
                    id={`${listId}-${i}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={i === active}
                    className="cursor-pointer px-3 py-2 text-sm aria-selected:bg-muted hover:bg-muted"
                    onPointerEnter={() => ahead(s.id)}
                    onPointerLeave={() => ahead(null)}
                    onClick={() => {
                      setCategory(null);
                      choose(s);
                    }}
                  >
                    <Row s={s} />
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
      {(text || alwaysClearable) && (
        <button
          type="button"
          aria-label={clearLabel}
          className="absolute inset-y-0 right-2 my-auto flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
          onClick={() => {
            committed.current = "";
            setText("");
            setOpen(false);
            setActive(-1);
            onClear?.();
          }}
        >
          ✕
        </button>
      )}
      {failed && !open && (
        <p role="alert" className="mt-1 px-2 text-xs text-destructive">
          {t.searchUnavailable}
        </p>
      )}
    </div>
  );
}

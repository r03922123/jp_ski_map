"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { parchmentWords } from "./strings";

const INK_MS = 1500; // the ink's animation in parchment.css

type State = "blank" | "inking" | "open";

/** The blank parchment and its oath; then the map, as ink coming through; then blank again. */
export function ParchmentReveal({
  title,
  initialOpen,
  keep,
  still,
  children,
}: {
  /** whose map it is, when not the valley's */
  title?: string;
  initialOpen: boolean;
  /** the rest of the address, to keep when the page is asked for again */
  keep: Record<string, string | null>;
  /** no animation: the map is there at once */
  still: boolean;
  /** given the button that folds the map */
  children: (fold: ReactNode) => ReactNode;
}) {
  const { locale } = useI18n();
  const words = parchmentWords(locale);
  const [state, setState] = useState<State>(initialOpen ? "open" : "blank");
  const [folded, setFolded] = useState(false);
  const unfoldButton = useRef<HTMLButtonElement>(null);
  const map = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state !== "inking") return;
    const timer = setTimeout(() => setState("open"), INK_MS);
    return () => clearTimeout(timer);
  }, [state]);

  // the button that was pressed is gone: the focus goes to what took its place
  const pressed = useRef(false);
  const blank = state === "blank";
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    (blank ? unfoldButton : map).current?.focus({ preventScroll: true });
  }, [blank]);
  const go = (next: State) => {
    pressed.current = true;
    setState(next);
  };

  if (blank)
    return (
      <div data-parchment="blank" className="pm-blank">
        <h1 className="sr-only">{title ?? words.title}</h1>
        <p className="pm-oath">{folded ? words.farewell : words.oath}</p>
        <p className="m-0">{words.oathHint}</p>
        {/* The buttons are in sight before the page's script is: pressed that early, they ask
            for the open map as a plain form does, so that no press is lost. */}
        <form action="/parchment" className="contents">
          <input type="hidden" name="open" value="1" />
          {Object.entries(keep).map(
            ([name, value]) =>
              value && (
                <input key={name} type="hidden" name={name} value={value} />
              ),
          )}
          <button
            ref={unfoldButton}
            type="submit"
            className="pm-seal"
            onClick={(e) => {
              e.preventDefault();
              go(still ? "open" : "inking");
            }}
          >
            {words.unfold}
          </button>
          <button
            type="submit"
            className="pm-quiet"
            onClick={(e) => {
              e.preventDefault();
              go("open");
            }}
          >
            {words.skip}
          </button>
        </form>
      </div>
    );
  return (
    <div
      ref={map}
      data-parchment={state}
      tabIndex={-1}
      className={`outline-none ${state === "inking" ? "pm-inking" : ""}`}
    >
      {state === "inking" && (
        <button
          type="button"
          className={`pm-quiet pm-skip`}
          onClick={() => setState("open")}
        >
          {words.skip}
        </button>
      )}
      {children(
        <button
          type="button"
          className="pm-quiet"
          onClick={() => {
            setFolded(true);
            go("blank");
          }}
        >
          {words.fold}
        </button>,
      )}
    </div>
  );
}

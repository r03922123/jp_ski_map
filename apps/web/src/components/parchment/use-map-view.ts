"use client";

import {
  type PointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Point } from "./project";
import {
  between,
  clampView,
  type Frame,
  minK,
  type View,
  zoomAt,
} from "./view";

const MOVE_MS = 520;
const SETTLE_MS = 130;
const DRAG_PX = 6; // less than this is a tap
/** Before the page is laid out, and in a test without a layout. */
const NO_FRAME: Frame = { width: 600, height: 750 };

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

/**
 * The frame's view of the sheet, and the fingers, mouse, wheel and keys that move it. `drawn`
 * is the view the ink was last drawn for: while the map moves the ink is only stretched, and
 * it is drawn again once the map rests.
 */
export function useMapView(
  frameRef: RefObject<HTMLElement | null>,
  first: (frame: Frame) => View,
  still: boolean,
) {
  const [frame, setFrame] = useState(NO_FRAME);
  const [view, setView] = useState(() => first(NO_FRAME));
  const [drawn, setDrawn] = useState(view);
  const live = useRef({ view, frame, target: first, own: false });
  const moving = useRef(0);

  const show = useCallback((next: View) => {
    live.current.view = next;
    setView(next);
  }, []);

  const go = useCallback(
    (target: (frame: Frame) => View, how: { jump?: boolean } = {}) => {
      cancelAnimationFrame(moving.current);
      live.current.target = target;
      live.current.own = false;
      const from = live.current.view;
      const to = clampView(target(live.current.frame), live.current.frame);
      if (still || how.jump || document.hidden) {
        show(to);
        setDrawn(to);
        return;
      }
      let start: number | null = null;
      const step = (now: number) => {
        start ??= now;
        const t = Math.min(1, (now - start) / MOVE_MS);
        show(t === 1 ? to : between(from, to, ease(t)));
        if (t < 1) moving.current = requestAnimationFrame(step);
      };
      moving.current = requestAnimationFrame(step);
    },
    [show, still],
  );

  /** The reader's own move: a resize then keeps it, and doesn't go back to a target. */
  const nudge = useCallback(
    (next: (view: View, frame: Frame) => View) => {
      cancelAnimationFrame(moving.current);
      live.current.own = true;
      show(next(live.current.view, live.current.frame));
    },
    [show],
  );

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = el;
      const now = live.current;
      if (!width || !height) return;
      if (width === now.frame.width && height === now.frame.height) return;
      cancelAnimationFrame(moving.current);
      now.frame = { width, height };
      const next = clampView(
        now.own ? now.view : now.target(now.frame),
        now.frame,
      );
      setFrame(now.frame);
      show(next);
      setDrawn(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [frameRef, show]);
  useEffect(() => () => cancelAnimationFrame(moving.current), []);

  // draw again when the map rests, or when the stretched ink no longer fills the frame
  useEffect(() => {
    if (view === drawn) return;
    const ratio = view.k / drawn.k;
    const off = Math.max(
      (Math.abs(view.x - drawn.x) * view.k) / frame.width,
      (Math.abs(view.y - drawn.y) * view.k) / frame.height,
    );
    if (ratio > 3 || ratio < 0.6 || off > ratio - 0.5) {
      setDrawn(view);
      return;
    }
    const timer = setTimeout(() => setDrawn(view), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [view, drawn, frame]);

  // --- fingers and mouse ---
  const down = useRef(new Map<number, Point>());
  const start = useRef<Point | null>(null);
  const dragged = useRef(false);
  const at = (e: { clientX: number; clientY: number }): Point => {
    const box = frameRef.current?.getBoundingClientRect();
    return { x: e.clientX - (box?.left ?? 0), y: e.clientY - (box?.top ?? 0) };
  };
  const release = (e: PointerEvent) => {
    down.current.delete(e.pointerId);
  };
  const gestures = {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (down.current.size === 0) {
        start.current = at(e);
        dragged.current = false;
      }
      down.current.set(e.pointerId, at(e));
    },
    onPointerMove: (e: PointerEvent) => {
      const before = down.current.get(e.pointerId);
      if (!before) return;
      // a mouse let go outside the frame before it was a drag
      if (e.pointerType === "mouse" && e.buttons === 0) return release(e);
      const now = at(e);
      if (!dragged.current) {
        const from = start.current ?? before;
        if (
          down.current.size < 2 &&
          Math.hypot(now.x - from.x, now.y - from.y) < DRAG_PX
        )
          return;
        dragged.current = true;
      }
      // only now: a tap has to reach the label under it
      frameRef.current?.setPointerCapture?.(e.pointerId);
      const other = [...down.current].find(([id]) => id !== e.pointerId)?.[1];
      down.current.set(e.pointerId, now);
      if (!other) {
        nudge((v, f) =>
          clampView(
            {
              ...v,
              x: v.x - (now.x - before.x) / v.k,
              y: v.y - (now.y - before.y) / v.k,
            },
            f,
          ),
        );
        return;
      }
      const apart = (p: Point) =>
        Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
      const middle = (p: Point) => ({
        x: (p.x + other.x) / 2,
        y: (p.y + other.y) / 2,
      });
      const [was, is] = [middle(before), middle(now)];
      nudge((v, f) => {
        const near = zoomAt(v, f, was, apart(now) / apart(before));
        return clampView(
          {
            ...near,
            x: near.x - (is.x - was.x) / near.k,
            y: near.y - (is.y - was.y) / near.k,
          },
          f,
        );
      });
    },
    onPointerUp: release,
    onPointerCancel: release,
    onClickCapture: (e: {
      preventDefault(): void;
      stopPropagation(): void;
    }) => {
      // the end of a drag that began on a label is no press of it
      if (!dragged.current) return;
      dragged.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const { view: v, frame: f } = live.current;
      // the whole sheet is in sight: the wheel is the page's again
      if (e.deltaY > 0 && v.k <= minK(f) * 1.001) return;
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const speed = e.ctrlKey ? 0.01 : 0.0018; // a trackpad's pinch comes as ctrl + wheel
      const box = el.getBoundingClientRect();
      const p = { x: e.clientX - box.left, y: e.clientY - box.top };
      nudge((view, frame) =>
        zoomAt(
          view,
          frame,
          p,
          Math.exp(-Math.max(-120, Math.min(120, px)) * speed),
        ),
      );
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [frameRef, nudge]);

  return { frame, view, drawn, go, nudge, gestures };
}

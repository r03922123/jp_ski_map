"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Download, Share } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fetchResortSnow } from "@/lib/api";
import { useBackToClose } from "@/lib/back-close";
import { useI18n } from "@/lib/i18n";
import type { Format } from "@/lib/share/layout";
import { resortSnowQuery } from "@/lib/snow-contract";
import { cn } from "@/lib/utils";

/** The shapes a person is offered; `og` is for link previews. */
type Shape = Exclude<Format, "og">;
const SIZES: Record<Shape, string> = {
  // as wide as the sheet, or as the height it may take: one or the other, or it is squashed
  feed: "aspect-4/5 w-[min(100%,calc(min(56dvh,30rem)*4/5))]",
  story: "aspect-9/16 w-[min(100%,calc(min(56dvh,30rem)*9/16))]",
};

/** Share: the resort's or the valley's snow card as a picture (SPEC-share-cards). */
export function ShareCard({
  area,
  className,
}: {
  /** a resort's id, or "valley" */
  area: string;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        type="button"
        ref={button}
        data-share-card={area}
        aria-label={t.shareSnowCard}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn("grid size-11 place-items-center", className)}
      >
        <Share aria-hidden="true" className="size-[18px]" />
      </button>
      {open && (
        <ShareDialog
          area={area}
          onClose={() => {
            setOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}

type Picture = { file: File; url: string; format: Shape };

function ShareDialog({ area, onClose }: { area: string; onClose: () => void }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [format, setFormat] = useState<Shape>("feed");
  const [picture, setPicture] = useState<Picture | "failed" | null>(null);
  const [tries, setTries] = useState(0);
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  useBackToClose(true, onClose);
  useEffect(() => dialog.current?.focus(), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks again
  useEffect(() => {
    const stop = new AbortController();
    let url: string | null = null;
    setPicture(null);
    (async () => {
      // the page may hold a ten-minute-old answer: it and the card show the same report
      const snow = await fetchResortSnow();
      client.setQueryData(resortSnowQuery.queryKey, snow);
      const newest = snow
        .map((s) => s.asOf)
        .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      // `at` is for the CDN, which must not answer with an older report's picture
      const query = new URLSearchParams({ format, at: newest ?? "" });
      const res = await fetch(`/card/${area}?${query}`, {
        signal: stop.signal,
      });
      if (!res.ok) throw new Error(`card: ${res.status}`);
      const file = new File(
        [await res.blob()],
        `hakuba-${area}-${format}.png`,
        {
          type: "image/png",
        },
      );
      if (stop.signal.aborted) return;
      url = URL.createObjectURL(file);
      setPicture({ file, url, format });
    })().catch(() => {
      if (!stop.signal.aborted) setPicture("failed");
    });
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [area, format, tries]);

  // the picture of the other shape is still here for a moment after a tap: neither shown nor shared
  const ready =
    picture !== null && picture !== "failed" && picture.format === format
      ? picture
      : null;
  const canShare =
    ready !== null && !!navigator.canShare?.({ files: [ready.file] });

  // a portal: the button stands in cards and glass that would clip a fixed dialog
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center">
      <button
        type="button"
        aria-label={t.closeWord}
        tabIndex={-1}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[96dvh] w-full max-w-sm flex-col gap-3 overflow-y-auto rounded-t-2xl bg-background p-4 pb-[calc(1rem+var(--safe-bottom))] shadow-xl outline-none md:rounded-2xl md:pb-4"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault(); // the resort's card under it keeps its own Escape
            onClose();
          }
        }}
      >
        <h2 id={titleId} className="m-0 font-semibold">
          {t.shareSnowCard}
        </h2>
        <fieldset
          aria-label={t.cardShape}
          className="m-0 flex rounded-xl border-0 bg-muted p-1"
        >
          {(["feed", "story"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={format === f}
              onClick={() => setFormat(f)}
              className="min-h-11 flex-1 rounded-lg text-sm font-semibold text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground"
            >
              {t.cardShapes[f]}
            </button>
          ))}
        </fieldset>
        <div
          className={cn(
            "mx-auto grid shrink-0 place-items-center overflow-hidden rounded-lg bg-[#07090d] text-sm text-[#eafcff]",
            SIZES[format],
          )}
        >
          {ready ? (
            // biome-ignore lint/performance/noImgElement: a blob, not a file Next can resize
            <img
              data-share-picture={format}
              src={ready.url}
              alt={t.shareSnowCard}
              className="size-full"
            />
          ) : picture === "failed" ? (
            <div
              role="alert"
              className="flex flex-col items-center gap-3 p-4 text-center"
            >
              {t.cardFailed}
              <button
                type="button"
                onClick={() => setTries((n) => n + 1)}
                className="min-h-11 rounded-full border border-[#7fefff] px-5 font-semibold"
              >
                {t.tryAgain}
              </button>
            </div>
          ) : (
            <output>{t.drawingCard}</output>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canShare && ready && (
            <button
              type="button"
              onClick={() => {
                // closing the phone's share sheet is an answer, not an error
                navigator.share({ files: [ready.file] }).catch(() => {});
              }}
              className="flex min-h-12 flex-auto items-center justify-center gap-2 rounded-[14px] bg-primary px-3 font-bold whitespace-nowrap text-primary-foreground"
            >
              <Share aria-hidden="true" className="size-4" />
              {t.shareWord}
            </button>
          )}
          <a
            href={ready?.url}
            download={ready?.file.name}
            aria-disabled={!ready}
            className={cn(
              "flex min-h-12 flex-auto items-center justify-center gap-2 rounded-[14px] px-3 font-bold whitespace-nowrap aria-disabled:opacity-50",
              canShare
                ? "bg-secondary text-secondary-foreground"
                : "bg-primary text-primary-foreground",
            )}
          >
            <Download aria-hidden="true" className="size-4" />
            {t.saveImage}
          </a>
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 flex-auto rounded-[14px] border px-4 font-semibold"
          >
            {t.closeWord}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

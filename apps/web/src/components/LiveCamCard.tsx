"use client";

import { useState } from "react";
import { MapCard } from "@/components/MapCard";
import type { Resort } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

type LiveCamera = NonNullable<Resort["liveCameras"]>[number];

function youtubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (
      parsed.hostname === "www.youtube.com" ||
      parsed.hostname === "youtube.com"
    ) {
      return parsed.searchParams.get("v");
    }
    if (parsed.hostname === "youtu.be") {
      return parsed.pathname.slice(1) || null;
    }
  } catch {
    return null;
  }
  return null;
}

function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Floating card for checking a resort's live cameras (crowdness / visibility).
 * Multiple feeds collapse into pill tabs inside one card.
 */
export function LiveCamCard({
  resort,
  onClose,
  focusOnOpen,
}: {
  resort: Resort;
  onClose: () => void;
  focusOnOpen?: boolean;
}) {
  const { locale, t } = useI18n();
  const cams: LiveCamera[] = resort.liveCameras ?? [];
  const [activeIdx, setActiveIdx] = useState(0);
  const cam = cams[activeIdx] ?? cams[0];

  if (!cam) return null;

  const ytId = cam.kind === "youtube" ? youtubeVideoId(cam.url) : null;

  return (
    <MapCard
      title={t.liveCamsOf(locale === "ja" ? resort.name.ja : resort.name.en)}
      subtitle={locale === "ja" ? resort.name.en : resort.name.ja}
      onClose={onClose}
      focusOnOpen={focusOnOpen}
    >
      {cams.length > 1 && (
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label={t.cameraFeeds}
        >
          {cams.map((c, idx) => (
            <button
              key={c.url}
              type="button"
              role="tab"
              aria-selected={idx === activeIdx}
              onClick={() => setActiveIdx(idx)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                idx === activeIdx
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      {ytId && (
        <div className="overflow-hidden rounded-lg bg-black">
          <iframe
            title={`${resort.name.en} ${cam.label}`}
            src={`https://www.youtube-nocookie.com/embed/${ytId}?playsinline=1&rel=0`}
            className="aspect-video w-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <a
          href={cam.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground no-underline"
        >
          <span>{t.openCamera(cam.label)}</span>
        </a>
        <span>
          {t.viaSource(
            sourceHost(cam.kind === "webpage" ? cam.url : cam.source),
          )}
        </span>
      </div>
    </MapCard>
  );
}

"use client";

import { useCallback, useState } from "react";
import { CamPlayer, type CamState } from "@/components/CamPlayer";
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
 * Multiple feeds collapse into pill tabs inside one card. "Live now" shows only while the
 * player itself says the stream is live; a feed that fails says so and links to its source.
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
  const [camState, setCamState] = useState<CamState>("connecting");
  const [attempt, setAttempt] = useState(0);
  const cam = cams[activeIdx] ?? cams[0];

  const show = useCallback((idx: number) => {
    setActiveIdx(idx);
    setCamState("connecting");
  }, []);

  if (!cam) return null;

  const isStream = cam.kind === "youtube";
  const ytId = isStream ? youtubeVideoId(cam.url) : null;
  const failed = isStream && (!ytId || camState === "failed");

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
              onClick={() => idx !== activeIdx && show(idx)}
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

      {ytId && !failed && (
        <CamPlayer
          key={`${ytId}-${attempt}`}
          videoId={ytId}
          title={`${resort.name.en} ${cam.label}`}
          state={camState}
          onState={setCamState}
        />
      )}
      {failed && (
        <div
          aria-live="polite"
          data-cam-failed
          className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-lg bg-muted px-4 text-center text-sm"
        >
          <p className="m-0 font-semibold">{t.camUnavailable}</p>
          <p className="m-0 text-muted-foreground">{t.camUnavailableHint}</p>
          {ytId && (
            <button
              type="button"
              onClick={() => {
                setCamState("connecting");
                setAttempt((n) => n + 1);
              }}
              className="mt-1 min-h-9 rounded-md border px-3 text-xs font-medium"
            >
              {t.tryAgain}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <a
          href={failed ? cam.source : cam.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground no-underline"
        >
          <span>{failed ? t.openCameraSource : t.openCamera(cam.label)}</span>
        </a>
        {isStream && camState === "live" && (
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <span
              aria-hidden="true"
              className="size-2 rounded-full bg-red-600"
            />
            {t.camLiveNow}
          </span>
        )}
        {isStream && camState === "still" && (
          <span className="font-medium text-ink">{t.camStill}</span>
        )}
        <span>
          {t.viaSource(
            sourceHost(cam.kind === "webpage" ? cam.url : cam.source),
          )}
        </span>
      </div>
    </MapCard>
  );
}

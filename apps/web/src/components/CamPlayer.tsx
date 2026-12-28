"use client";

import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";

/** "ready" is a player that answers but isn't known to show a live picture. */
export type CamState = "connecting" | "ready" | "live" | "failed";

const PLAYER = "https://www.youtube-nocookie.com";
/** no word from the player: blocked, offline, or YouTube is down */
export const ANSWER_MS = 15_000;
/** the player is there, but no picture follows: it spins, or stays black */
export const PICTURE_MS = 20_000;

// YouTube's own numbers (IFrame Player API, onStateChange)
const UNSTARTED = -1;
const ENDED = 0;
const PLAYING = 1;
const BUFFERING = 3;

type PlayerMessage = {
  event?: string;
  info?: { playerState?: number; videoData?: { isLive?: boolean } } | number;
};

function parse(data: unknown): PlayerMessage | null {
  if (typeof data !== "string") return null;
  try {
    return JSON.parse(data);
  } catch {
    return null; // not the player's: its messages are JSON
  }
}

/**
 * A YouTube live stream that notices when it isn't one. The player reports over postMessage,
 * the way YouTube's iframe_api script listens to it, without loading that script. It starts by
 * itself, muted: before playing, the player shows an old still and can't say if it is live.
 */
export function CamPlayer({
  videoId,
  title,
  state,
  onState,
}: {
  videoId: string;
  title: string;
  state: CamState;
  onState: (state: CamState) => void;
}) {
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let noPicture: ReturnType<typeof setTimeout> | undefined;
    let needsTap = false;
    let answered = false;
    let playerState: number | undefined;
    let isLive = false;
    const fail = () => onState("failed");
    const unanswered = setTimeout(fail, ANSWER_MS);
    // the player answers only once its own script runs, so ask until it does
    const ask = setInterval(() => {
      for (const message of [
        { event: "listening" },
        {
          event: "command",
          func: "addEventListener",
          args: ["onAutoplayBlocked"],
        },
      ])
        frame.current?.contentWindow?.postMessage(
          JSON.stringify(message),
          PLAYER,
        );
    }, 300);
    const pictureCame = () => {
      clearTimeout(noPicture);
      noPicture = undefined;
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== PLAYER || e.source !== frame.current?.contentWindow)
        return;
      const message = parse(e.data);
      if (!message?.event) return;
      if (message.event === "onError") return fail();
      if (!answered) {
        answered = true;
        clearTimeout(unanswered);
        clearInterval(ask);
        onState("ready");
      }
      if (message.event === "onAutoplayBlocked") {
        // the browser wants a tap first (a phone saving power): its play button waits
        needsTap = true;
        pictureCame();
      }
      const info = typeof message.info === "object" ? message.info : null;
      if (!info) return;
      const told = info.videoData?.isLive;
      if (told !== undefined) isLive = told;
      if (info.playerState !== undefined) {
        playerState = info.playerState;
        if (playerState === ENDED) return fail();
        if (
          playerState === BUFFERING ||
          (playerState === UNSTARTED && !needsTap)
        )
          noPicture ??= setTimeout(fail, PICTURE_MS);
        else pictureCame();
        // paused or stalled, the picture is no longer now's
        if (playerState !== PLAYING) onState("ready");
      }
      if (playerState !== PLAYING) return;
      if (isLive) onState("live");
      // a finished stream plays on as its recording. Before it plays, the player calls every
      // video not live, so only what it says while playing counts
      else if (told === false) fail();
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(unanswered);
      clearTimeout(noPicture);
      clearInterval(ask);
    };
  }, [onState]);

  return (
    <div className="relative overflow-hidden rounded-lg bg-black">
      {state === "connecting" && (
        <p
          aria-live="polite"
          className="absolute inset-0 m-0 grid place-items-center text-sm text-white"
        >
          {t.camConnecting}
        </p>
      )}
      <iframe
        ref={frame}
        title={title}
        src={`${PLAYER}/embed/${videoId}?playsinline=1&rel=0&autoplay=1&mute=1&enablejsapi=1`}
        // until the player answers, this could be the browser's own broken-page picture
        className={`aspect-video w-full border-0 ${state === "connecting" ? "opacity-0" : ""}`}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    </div>
  );
}

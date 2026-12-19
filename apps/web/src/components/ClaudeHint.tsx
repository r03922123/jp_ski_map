"use client";

import { ArrowUpRight, CirclePlay, MessageCircle, X } from "lucide-react";
import { useState } from "react";

export function ClaudeHint() {
  const [watching, setWatching] = useState(false);
  return (
    <section className="rounded-2xl border border-sky-200 bg-sky-50 px-3 pt-3 pb-1 text-sm text-[#10324a]">
      <h3 className="flex items-center gap-2 font-bold">
        <MessageCircle size={18} aria-hidden />
        Ask Claude about shuttles
      </h3>
      <p className="mt-1">
        “Which bus goes from Hotel Hakuba to Happo-One after 8 am tomorrow?”
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-1 font-semibold">
        <a
          href="https://claude.ai/directory/hakuba-ski-map"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-primary hover:underline"
        >
          Open in Claude <ArrowUpRight size={16} aria-hidden />
        </a>
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-1 hover:underline"
          aria-expanded={watching}
          onClick={() => setWatching(!watching)}
        >
          {watching ? (
            <X size={16} aria-hidden />
          ) : (
            <CirclePlay size={16} aria-hidden />
          )}
          {watching ? "Close tour" : "Watch tour · 20s"}
        </button>
      </div>
      {watching && (
        <div className="space-y-2 pb-2">
          <video
            className="w-full rounded-xl"
            src="/claude-tour.mp4"
            aria-label="How to add Hakuba Ski Map in Claude"
            controls
            playsInline
            muted
            autoPlay
          />
          <p>
            Find Hakuba Ski Map by jie-hong-lin in Claude’s directory. Sign in,
            add it and choose Try in chat. No server URL needed.
          </p>
          <p>
            For January 20, 2027, the scheduled trip above runs from 8:14 to
            8:19 am JST. Check the timetable for your date.
          </p>
        </div>
      )}
    </section>
  );
}

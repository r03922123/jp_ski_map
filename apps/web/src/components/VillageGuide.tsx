"use client";

import { skipToken, useQueries } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Compass,
  Flag,
  MapPin,
  MountainSnow,
  Share2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ClaudeHint } from "@/components/ClaudeHint";
import {
  type Coord,
  fetchRoute,
  type Resort,
  type Suggestion,
} from "@/lib/api";
import { useBackToClose } from "@/lib/back-close";
import { nowInHakuba } from "@/lib/depart-at";
import { formatDuration } from "@/lib/format";
import { useRider } from "@/lib/game/rider";
import { useI18n } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import {
  afterVisit,
  guide,
  meetingUrl,
  publicPins,
  readMeeting,
} from "@/lib/village";

const action =
  "rounded-xl px-3 min-h-11 bg-slate-100 text-sm font-semibold text-slate-800 hover:bg-sky-100";
const primary =
  "rounded-xl px-4 min-h-11 bg-primary text-white text-sm font-semibold hover:bg-blue-800";
const categories = ["Rentals", "Shops", "Food", "Onsen", "Meet", "Passport"];

export function VillageGuide({
  resorts,
  origin,
  onRoute,
  onShow,
  onContinue,
  onwardName,
  onAdd,
  compact,
  hidden,
}: {
  resorts: Resort[];
  origin: Coord | null;
  onContinue: (p: Suggestion, at: string) => void;
  onShow: (place: Suggestion) => void;
  onwardName?: string;
  onAdd?: (p: Suggestion) => void;
  onRoute: (place: Suggestion, at?: string) => void;
  compact: boolean;
  hidden: boolean;
}) {
  const { locale, t } = useI18n();
  const categoryLabels: Record<string, string> = {
    Rentals: t.guideRentals,
    Shops: t.guideShops,
    Food: t.guideFood,
    Onsen: t.guideOnsen,
    Meet: t.guideMeet,
    Passport: t.guidePassport,
  };
  const [minutes, setMinutes] = useState(30);
  const [section, setSection] = useState("");
  const [pin, setPin] = useState("");
  const [time, setTime] = useState("");
  const [status, setStatus] = useState("");
  const [incoming, setIncoming] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const rider = useRider();
  const pins = publicPins(resorts);
  const chosen = pins.find((p) => p.id === pin);
  const [base, setBase] = useState("");
  const slopes = pins.filter((p) => p.source === "base");
  const lift =
    slopes.find((p) => p.id === base) ??
    slopes.find((p) => p.id.endsWith("adam-gondola"));
  const list = guide.filter((p) => p.categories.includes(section));
  const walks = useQueries({
    queries: list.map((p) => ({
      queryKey: ["guideWalk", p.id, origin],
      enabled: !!origin,
      queryFn: origin ? () => fetchRoute("walk", origin, p.coord) : skipToken,
      retry: false,
      staleTime: 600000,
    })),
  });
  const carry = useQueries({
    queries: list.map((p) => ({
      queryKey: ["carry", p.id, lift?.id],
      enabled: section === "Rentals" && !!lift,
      queryFn: lift ? () => fetchRoute("walk", p.coord, lift.coord) : skipToken,
      retry: false,
      staleTime: 600000,
    })),
  });
  useEffect(() => {
    const m = readMeeting(window.location.search);
    if (m) {
      setPin(m.id);
      setTime(m.at);
      setSection("Meet");
      setIncoming(true);
    }
  }, []);
  useEffect(() => {
    const dialog = ref.current;
    if (section) dialog?.showModal();
    else if (dialog?.open) dialog.close();
  }, [section]);
  function close() {
    setSection("");
    setStatus("");
    setIncoming(false);
  }
  useBackToClose(!!section, close);
  function meet(id: string) {
    setPin(id);
    setIncoming(false);
    setStatus("");
    setSection("Meet");
    setTime(nowInHakuba(new Date(Date.now() + 3600000)));
  }
  const link =
    section === "Meet" && chosen && time
      ? meetingUrl(window.location.origin, chosen.id, time)
      : "";
  const now = useNow(section ? 30000 : null);
  const stale = !!time && time < nowInHakuba(now);
  async function share(copy: boolean) {
    if (!chosen || !link) return;
    try {
      if (!copy && navigator.share)
        await navigator.share({
          url: link,
          title: "Meet in Hakuba",
          text: `${chosen.name} · ${time.replace("T", " ")} JST`,
        });
      else {
        await navigator.clipboard.writeText(link);
        setStatus("Meeting link copied");
      }
    } catch {
      setStatus("You can copy the link below.");
    }
  }
  return (
    <>
      {!hidden && (
        <button
          type="button"
          aria-label={t.exploreHakuba}
          onClick={() => setSection("Rentals")}
          className={`fixed z-[4] flex min-h-11 items-center gap-2 bg-[#10324a] text-white shadow-lg rounded-full ${compact ? "top-[calc(var(--safe-top)+1rem+var(--trip-header-height))] left-3 px-3 max-md:[@media(max-height:479px)]:hidden" : "bottom-[calc(6.4rem+var(--safe-bottom))] left-3 px-4"} md:top-auto md:bottom-10 md:left-auto md:right-16 md:px-4`}
        >
          <Compass size={19} aria-hidden />
          <span className="font-semibold text-sm">
            {compact ? t.exploreShort : t.exploreHakuba}
          </span>
        </button>
      )}
      <dialog
        aria-label={t.exploreHakuba}
        ref={ref}
        onCancel={close}
        className="fixed m-auto w-[min(95vw,440px)] max-h-[88dvh] rounded-3xl bg-white text-slate-900 shadow-xl backdrop:bg-slate-950/30 backdrop:backdrop-blur-sm"
      >
        <div className="bg-[#10324a] text-white p-5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-bold tracking-[.16em]">
              <MountainSnow size={24} /> {t.hakubaValley}
            </span>
            <button
              type="button"
              onClick={close}
              aria-label={t.closeGuide}
              className="size-11 grid place-items-center rounded-full bg-white/10"
            >
              <X size={20} />
            </button>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">
            {section === "Meet"
              ? t.meetInHakuba
              : section === "Passport"
                ? t.skiPassport
                : t.aroundTheValley}
          </h2>
        </div>
        <div className="p-4 space-y-4">
          {!incoming && (
            <div className="grid grid-cols-3 gap-1">
              {categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={section === c}
                  className={`${action} aria-pressed:bg-primary aria-pressed:text-white`}
                  onClick={() =>
                    c === "Meet" ? meet(lift?.id ?? "rhythm") : setSection(c)
                  }
                >
                  {categoryLabels[c] ?? c}
                </button>
              ))}
            </div>
          )}
          {!incoming && section === "Rentals" && <ClaudeHint />}
          {section === "Passport" && (
            <>
              <h3 className="font-semibold">
                {t.resortsVisited(
                  Object.keys(rider.stamps).length,
                  resorts.length,
                )}
              </h3>
              <p className="text-sm">{t.passportHint}</p>
              {resorts.map((r) => (
                <div className="flex items-center gap-2 text-sm" key={r.id}>
                  <Flag
                    size={16}
                    fill={rider.stamps[r.id] ? "currentColor" : "none"}
                  />
                  {locale === "ja" ? r.name.ja : r.name.en} ·{" "}
                  {t.visits(rider.stamps[r.id]?.visits.length ?? 0)}
                </div>
              ))}
            </>
          )}
          {section === "Meet" && (
            <>
              {incoming ? (
                <>
                  <p className="text-lg font-semibold">
                    {chosen?.name ??
                      (resorts.length
                        ? "Meeting point unavailable"
                        : "Loading meeting point…")}
                  </p>
                  <p>{time.replace("T", " · ")} JST</p>
                </>
              ) : (
                <>
                  <label className="block text-sm">
                    Public meeting point
                    <select
                      className="block w-full min-h-11 rounded-lg border px-2"
                      value={pin}
                      onChange={(e) => {
                        setPin(e.target.value);
                        setStatus("");
                      }}
                    >
                      {pins.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    Meet at (JST)
                    <input
                      type="datetime-local"
                      value={time}
                      className="block w-full min-h-11 rounded-lg border px-2"
                      onChange={(e) => {
                        setTime(e.target.value);
                        setStatus("");
                      }}
                    />
                  </label>
                </>
              )}
              <p className="text-sm">
                {chosen?.nameJa && `${chosen.nameJa} · `} Only the public place
                and meeting time are shared. Everyone chooses their own start.
              </p>
              {stale && (
                <p role="alert">This meeting has passed. Choose a new time.</p>
              )}
              {incoming && stale && (
                <button
                  type="button"
                  className={action}
                  onClick={() => meet(pin)}
                >
                  Change time
                </button>
              )}
              {chosen && link && !stale && (
                <>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={primary}
                      onClick={() => {
                        onRoute(chosen, time);
                        close();
                      }}
                    >
                      Plan my route
                    </button>
                    <button
                      type="button"
                      className={action}
                      onClick={() => share(true)}
                    >
                      Copy link
                    </button>
                    {typeof navigator.share === "function" && (
                      <button
                        type="button"
                        aria-label="Share meeting"
                        className={action}
                        onClick={() => share(false)}
                      >
                        <Share2 size={18} />
                      </button>
                    )}
                  </div>
                  <output className="text-sm">{status}</output>
                  <input
                    aria-label="Public meeting link"
                    className="w-full min-h-11 rounded-lg bg-slate-100 px-2 text-xs"
                    readOnly
                    value={link}
                    onFocus={(e) => e.target.select()}
                  />
                </>
              )}
            </>
          )}
          {section === "Rentals" && (
            <label className="block text-xs font-medium text-slate-600">
              Compare the walk with gear to
              <select
                className="block w-full rounded-xl border px-2 mt-1 min-h-11 text-sm"
                value={lift?.id ?? ""}
                onChange={(e) => setBase(e.target.value)}
              >
                {slopes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {list.length > 0 && origin && (
            <label className="flex items-center gap-3 text-sm">
              Time at the stop
              <select
                className="min-h-11 rounded-lg border px-2"
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value))}
              >
                {[10, 20, 30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </label>
          )}
          {list
            .map((p, i) => ({
              p,
              i,
              walk: walks[i].data,
              gear: section === "Rentals" ? carry[i].data : undefined,
            }))
            .sort(
              (a, b) =>
                (a.gear?.durationS ?? Infinity) -
                (b.gear?.durationS ?? Infinity),
            )
            .map(({ p, i, walk }) => (
              <article key={p.id} className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold">
                    {p.name}{" "}
                    <span className="text-xs font-normal">{p.nameJa}</span>
                  </h3>
                  <button
                    type="button"
                    aria-label={`Show ${p.name} on map`}
                    className="inline-flex items-center min-h-11 px-2 text-sm text-primary font-semibold"
                    onClick={() => {
                      onShow(p);
                      close();
                    }}
                  >
                    <MapPin size={16} aria-hidden /> Map
                  </button>
                </div>
                <p className="text-sm text-slate-600">{p.detail}</p>
                <p className="text-sm font-medium text-sky-900">
                  {walk && `From start ~${formatDuration(walk.durationS)} `}
                  {section === "Rentals" &&
                    carry[i].data &&
                    `Carry gear ~${formatDuration(carry[i].data.durationS)}`}
                  {(carry[i].isError || walks[i].isError) &&
                    "Walk estimate unavailable"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={primary}
                    onClick={() => {
                      onRoute(p);
                      close();
                    }}
                  >
                    {t.directions}
                  </button>
                  <button
                    type="button"
                    className={action}
                    aria-label={`${t.meetHere} ${p.name}`}
                    onClick={() => meet(p.id)}
                  >
                    {t.meetHere}
                  </button>
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary"
                  >
                    {t.website}
                    <ArrowUpRight size={16} />
                  </a>
                </div>
                {onAdd && (
                  <button
                    type="button"
                    className={action}
                    onClick={() => {
                      onAdd(p);
                      close();
                    }}
                  >
                    {t.addToWalkingRoute}
                  </button>
                )}
                {walk && onwardName && now.getTime() > 0 && (
                  <button
                    type="button"
                    className="min-h-11 text-left text-sm text-primary font-semibold"
                    onClick={() => {
                      onContinue(
                        p,
                        afterVisit(nowInHakuba(), walk.durationS, minutes),
                      );
                      close();
                    }}
                  >
                    Walk now · Check buses to {onwardName} after{" "}
                    {afterVisit(
                      nowInHakuba(now),
                      walk.durationS,
                      minutes,
                    ).slice(11)}{" "}
                    JST
                  </button>
                )}
              </article>
            ))}
          {list.length > 0 && (
            <p className="text-xs text-slate-600">
              Approximate pins · © OpenStreetMap contributors. Check
              availability and hours with the business. Walking estimates
              exclude fitting and shopping.
            </p>
          )}
          {/* Full navigation keeps the guide history cleanup from popping the new page. */}
          <a
            href="/connect"
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-sm text-primary"
          >
            {t.connectAiAssistant} <ArrowUpRight size={16} aria-hidden />
          </a>
        </div>
      </dialog>
    </>
  );
}

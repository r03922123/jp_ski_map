"use client";

/**
 * Interactive 4-step guided web tour showing how to use Hakuba Ski Map's WebMCP
 * tools with the user's own Chrome AI assistant (Gemini in Chrome or ChatGPT
 * Chrome extension).
 */

import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Hotel,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { hotelOf, useSaved } from "@/lib/saved-places";
import type { WebMcpSupport } from "@/lib/webmcp/protocol";

type ChromeAgent = "gemini" | "chatgpt";

const TOTAL_STEPS = 4;

export function WebMcpTour({ support }: { support: WebMcpSupport | null }) {
  const { t } = useI18n();
  const saved = useSaved();
  const hotel = hotelOf(saved);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [agent, setAgent] = useState<ChromeAgent>("gemini");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  const prompts = [
    {
      key: "p1",
      label: t.webMcpTourPrompt1Label,
      text: t.webMcpTourPrompt1,
    },
    {
      key: "p2",
      label: t.webMcpTourPrompt2Label,
      text: t.webMcpTourPrompt2,
    },
    {
      key: "p3",
      label: t.webMcpTourPrompt3Label,
      text: t.webMcpTourPrompt3,
    },
  ];

  return (
    <div className="mt-3" data-webmcp-tour>
      <button
        type="button"
        data-webmcp-tour-toggle
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-sky-700"
      >
        {open ? <X size={15} aria-hidden /> : <Compass size={15} aria-hidden />}
        {open ? t.webMcpTourClose : t.webMcpTourOpen}
      </button>

      {open && (
        <section
          aria-label={t.webMcpTourLabel}
          data-webmcp-tour-panel
          className="mt-3 rounded-2xl border border-sky-200 bg-sky-50/50 p-4 text-xs text-slate-800"
        >
          {/* Progress header + agent picker */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-sky-900">
              {t.webMcpTourStepCounter(step + 1, TOTAL_STEPS)}
            </span>
            <fieldset
              aria-label={t.webMcpTourAgentLabel}
              className="m-0 inline-flex rounded-lg border border-sky-200 bg-white p-0.5"
            >
              {(
                [
                  ["gemini", t.webMcpTourAgentGemini],
                  ["chatgpt", t.webMcpTourAgentChatGpt],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={agent === id}
                  onClick={() => setAgent(id)}
                  className={`min-h-8 rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                    agent === id
                      ? "bg-sky-600 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </fieldset>
          </div>

          {/* Step dots */}
          <nav
            aria-label={t.webMcpTourLabel}
            className="mt-3 flex items-center gap-1.5"
          >
            {[0, 1, 2, 3].map((idx) => (
              <button
                key={idx}
                type="button"
                aria-label={t.webMcpTourStepCounter(idx + 1, TOTAL_STEPS)}
                aria-current={step === idx ? "step" : undefined}
                onClick={() => setStep(idx)}
                className={`h-2 flex-1 rounded-full transition-colors ${
                  idx <= step ? "bg-sky-600" : "bg-sky-200 hover:bg-sky-300"
                }`}
              />
            ))}
          </nav>

          {/* Step body */}
          <div className="mt-3.5 rounded-xl bg-white p-3.5 shadow-2xs">
            {step === 0 && (
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {t.webMcpTourStep1Title}
                </h3>
                <p className="mt-1.5 text-slate-700">
                  {support?.supported
                    ? t.webMcpTourStep1Ready
                    : t.webMcpTourStep1Flag}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      support?.supported
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    <CheckCircle2 size={13} aria-hidden />
                    {support?.supported
                      ? t.webMcpReady(support.api)
                      : t.webMcpStandby}
                  </span>
                  <Link
                    href="/"
                    className="inline-flex min-h-9 items-center gap-1 font-semibold text-primary hover:underline"
                  >
                    {t.openTheMap}
                    <ArrowUpRight size={13} aria-hidden />
                  </Link>
                </div>
              </div>
            )}

            {step === 1 && (
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {t.webMcpTourStep2Title}
                </h3>
                <p className="mt-1.5 text-slate-700">{t.webMcpTourStep2Desc}</p>
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-900">
                  <Hotel size={13} aria-hidden />
                  {hotel
                    ? t.webMcpTourStep2Saved(hotel.name)
                    : t.webMcpTourStep2None}
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {t.webMcpTourStep3Title}
                </h3>
                <p className="mt-1.5 text-slate-700">
                  {agent === "gemini"
                    ? t.webMcpTourStep3Gemini
                    : t.webMcpTourStep3ChatGpt}
                </p>
                <ul className="mt-2.5 space-y-2">
                  {prompts.map((item) => {
                    const isCopied = copiedKey === item.key;
                    return (
                      <li
                        key={item.key}
                        className="rounded-xl border border-slate-200 bg-slate-50/80 p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {item.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyText(item.key, item.text)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
                          >
                            {isCopied ? (
                              <Check size={12} aria-hidden />
                            ) : (
                              <Copy size={12} aria-hidden />
                            )}
                            {isCopied
                              ? t.webMcpTourCopiedPrompt
                              : t.webMcpTourCopyPrompt}
                          </button>
                        </div>
                        <p className="mt-1 text-slate-700">“{item.text}”</p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {step === 3 && (
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {t.webMcpTourStep4Title}
                </h3>
                <p className="mt-1.5 text-slate-700">{t.webMcpTourStep4Desc}</p>
                {/* Live-style mini preview of the Agent Activity HUD */}
                <div
                  aria-hidden="true"
                  className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 shadow-2xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                      <Sparkles size={13} className="text-sky-600" />
                      {t.webMcpTourPreviewSummary}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-semibold text-white">
                      <Undo2 size={11} />
                      {t.agentUndo}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                    <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-violet-800">
                      get_map_context · Browser local
                    </span>
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">
                      get_snow_conditions · Resort reports
                    </span>
                    <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-800">
                      control_map · None → happo-one
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer controls */}
          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft size={14} aria-hidden />
              {t.webMcpTourPrev}
            </button>

            {step < TOTAL_STEPS - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1))}
                className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-slate-900 px-3.5 font-semibold text-white hover:bg-slate-800"
              >
                {t.webMcpTourNext}
                <ChevronRight size={14} aria-hidden />
              </button>
            ) : (
              <Link
                href="/"
                className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-sky-600 px-3.5 font-semibold text-white hover:bg-sky-700"
              >
                {t.webMcpTourDone}
                <ArrowRight size={14} aria-hidden />
              </Link>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

"use client";

/**
 * Browser Agent (WebMCP) setup & Interactive Live Tool Studio on `/connect`.
 *
 * Lets visitors check whether their Chrome browser currently exposes `document.modelContext`,
 * see how Gemini in Chrome, ChatGPT Chrome extension, and Claude work with Hakuba Ski Map,
 * inspect all 8 WebMCP tools + annotations/schemas, and run live sample tool calls with zero
 * LLM API cost.
 */

import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { WebMcpTour } from "@/components/WebMcpTour";
import { useI18n } from "@/lib/i18n";
import { detectWebMcpSupport, type WebMcpSupport } from "@/lib/webmcp/protocol";
import { createWebMcpTools } from "@/lib/webmcp/tools";

type PresetRun = {
  toolName: string;
  labelKey: "webMcpPresetSnow" | "webMcpPresetSearch" | "webMcpPresetMap";
  args: Record<string, unknown>;
};

const PRESETS: readonly PresetRun[] = [
  {
    toolName: "get_snow_conditions",
    labelKey: "webMcpPresetSnow",
    args: {},
  },
  {
    toolName: "search_place",
    labelKey: "webMcpPresetSearch",
    args: { query: "Hotel Hakuba", limit: 3 },
  },
  {
    toolName: "control_map",
    labelKey: "webMcpPresetMap",
    args: {
      origin: {
        lat: 36.697108,
        lng: 137.8539256,
        name: "Hotel Hakuba",
        id: "osm:node/6312753047",
      },
      mode: "bus",
      resortId: "happo-one",
      reason: "Show earliest shuttle from Hotel Hakuba to Happo-One",
    },
  },
];

export function WebMcpConnectSection() {
  const { t } = useI18n();
  const [support, setSupport] = useState<WebMcpSupport | null>(null);
  const [expandedTool, setExpandedTool] = useState<string | null>(null);
  const [runningPreset, setRunningPreset] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<{
    tool: string;
    json: string;
    shareUrl?: string;
    ok: boolean;
  } | null>(null);

  const tools = useMemo(() => createWebMcpTools({ recordTrace: false }), []);

  useEffect(() => {
    setSupport(detectWebMcpSupport());
  }, []);

  async function runPreset(preset: PresetRun) {
    const tool = tools.find((item) => item.name === preset.toolName);
    if (!tool) return;
    setRunningPreset(preset.toolName);
    try {
      const output = (await tool.execute(preset.args)) as Record<
        string,
        unknown
      >;
      setRunResult({
        tool: preset.toolName,
        json: JSON.stringify(output, null, 2),
        shareUrl:
          typeof output?.shareUrl === "string" ? output.shareUrl : undefined,
        ok: output?.ok !== false,
      });
    } catch (err) {
      setRunResult({
        tool: preset.toolName,
        json: JSON.stringify(
          {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to run tool",
          },
          null,
          2,
        ),
        ok: false,
      });
    } finally {
      setRunningPreset(null);
    }
  }

  return (
    <section
      aria-labelledby="webmcp-heading"
      data-webmcp-section
      className="mt-6 rounded-3xl border border-sky-200/80 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="webmcp-heading"
          className="flex items-center gap-2 text-base font-bold text-slate-900"
        >
          <Sparkles size={18} aria-hidden className="text-sky-600" />
          {t.webMcpTitle}
        </h2>
        <span
          data-webmcp-status
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
            support?.supported
              ? "bg-emerald-100 text-emerald-800"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          {support?.supported ? (
            <>
              <CheckCircle2 size={13} aria-hidden />
              {t.webMcpReady(support.api)}
            </>
          ) : (
            <>
              <Cpu size={13} aria-hidden />
              {t.webMcpStandby}
            </>
          )}
        </span>
      </div>

      <p className="mt-2 text-sm text-slate-700">{t.webMcpSubtitle}</p>
      <WebMcpTour support={support} />

      <div className="mt-4 grid gap-2.5 text-xs">
        <div className="rounded-2xl bg-sky-50/70 p-3 text-slate-800">
          <div className="font-bold text-sky-950">{t.webMcpGeminiTitle}</div>
          <p className="mt-0.5 text-slate-700">{t.webMcpGeminiDesc}</p>
        </div>
        <div className="rounded-2xl bg-emerald-50/70 p-3 text-slate-800">
          <div className="font-bold text-emerald-950">
            {t.webMcpChatGptTitle}
          </div>
          <p className="mt-0.5 text-slate-700">{t.webMcpChatGptDesc}</p>
        </div>
        <div className="rounded-2xl bg-slate-50 p-3 text-slate-800">
          <div className="font-bold text-slate-900">{t.webMcpClaudeTitle}</div>
          <p className="mt-0.5 text-slate-700">{t.webMcpClaudeDesc}</p>
        </div>
      </div>

      {!support?.supported && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-950">
          <p className="font-semibold">{t.webMcpFlagTitle}</p>
          <p className="mt-0.5">
            {t.webMcpFlagDesc}{" "}
            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px]">
              chrome://flags/#enable-webmcp-testing
            </code>
          </p>
        </div>
      )}

      <div className="mt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
            {t.webMcpTryToolsTitle}
          </h3>
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            {t.openTheMap} <ArrowUpRight size={13} aria-hidden />
          </Link>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {PRESETS.map((preset) => {
            const busy = runningPreset === preset.toolName;
            return (
              <button
                key={preset.toolName}
                type="button"
                disabled={busy}
                onClick={() => void runPreset(preset)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-900 hover:border-sky-300 hover:bg-sky-50 disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 size={13} aria-hidden className="animate-spin" />
                ) : (
                  <Play size={13} aria-hidden className="text-sky-600" />
                )}
                {t[preset.labelKey]}
              </button>
            );
          })}
        </div>

        {runResult && (
          <div
            data-webmcp-test-output
            className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 text-slate-100"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <code className="font-mono font-semibold text-sky-300">
                  {runResult.tool}
                </code>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    runResult.ok
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {runResult.ok ? "ok" : "error"}
                </span>
              </div>
              {runResult.shareUrl && (
                <a
                  href={runResult.shareUrl}
                  className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:underline"
                >
                  {t.webMcpOpenResultOnMap}
                  <ExternalLink size={12} aria-hidden />
                </a>
              )}
            </div>
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[11px] leading-relaxed">
              {runResult.json}
            </pre>
          </div>
        )}
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ShieldCheck size={16} aria-hidden className="text-emerald-600" />
            {t.webMcpBrowserTools(tools.length)}
          </h3>
        </div>
        <ul className="mt-2.5 divide-y divide-slate-100 text-xs">
          {tools.map((tool) => {
            const open = expandedTool === tool.name;
            return (
              <li key={tool.name} className="py-2 first:pt-0 last:pb-0">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpandedTool(open ? null : tool.name)}
                  className="flex w-full items-start justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-900">
                        {tool.name}
                      </code>
                      <span className="font-semibold text-slate-800">
                        {tool.title}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          tool.annotations.readOnlyHint
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-sky-50 text-sky-700"
                        }`}
                      >
                        {tool.annotations.readOnlyHint
                          ? t.webMcpBadgeReadOnly
                          : t.webMcpBadgeMapControl}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-600">{tool.description}</p>
                  </div>
                  {open ? (
                    <ChevronUp
                      size={15}
                      aria-hidden
                      className="mt-1 shrink-0 text-slate-400"
                    />
                  ) : (
                    <ChevronDown
                      size={15}
                      aria-hidden
                      className="mt-1 shrink-0 text-slate-400"
                    />
                  )}
                </button>
                {open && (
                  <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-2.5 font-mono text-[10px] leading-relaxed text-slate-100">
                    {JSON.stringify(
                      {
                        annotations: tool.annotations,
                        inputSchema: tool.inputSchema,
                      },
                      null,
                      2,
                    )}
                  </pre>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

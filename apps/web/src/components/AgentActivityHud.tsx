"use client";

/**
 * Interpretable Agent Activity HUD for WebMCP.
 *
 * - Renders NOTHING when idle (0 px footprint; preserves clean map aesthetics).
 * - Appears automatically whenever a browser agent (Gemini in Chrome, ChatGPT,
 *   or any WebMCP client) invokes a tool on this page.
 * - Shows a live status pill with one-tap Undo and an expandable Trace Drawer
 *   displaying tool steps, latency, data provenance (reported vs model / published
 *   vs expected / browser local), exact map diffs, and shareable deep-links.
 */

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  type AgentTraceEntry,
  agentTraceStore,
  type ProvenanceKind,
  useAgentTrace,
} from "@/lib/webmcp/trace";

const PROVENANCE_TONE: Record<ProvenanceKind, string> = {
  reported: "bg-emerald-50 text-emerald-800 border-emerald-200",
  published: "bg-sky-50 text-sky-800 border-sky-200",
  model: "bg-amber-50 text-amber-900 border-amber-200",
  expected: "bg-amber-50 text-amber-900 border-amber-200",
  local: "bg-violet-50 text-violet-800 border-violet-200",
  catalog: "bg-slate-100 text-slate-700 border-slate-200",
  routing: "bg-blue-50 text-blue-800 border-blue-200",
};

function StatusIcon({ status }: { status: AgentTraceEntry["status"] }) {
  if (status === "running") {
    return (
      <Loader2
        size={15}
        aria-hidden
        className="shrink-0 animate-spin text-sky-600"
      />
    );
  }
  if (status === "done") {
    return (
      <CheckCircle2
        size={15}
        aria-hidden
        className="shrink-0 text-emerald-600"
      />
    );
  }
  return (
    <AlertTriangle size={15} aria-hidden className="shrink-0 text-amber-600" />
  );
}

export function AgentActivityHud() {
  const { t } = useI18n();
  const { entries, drawerOpen, undoStack } = useAgentTrace();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedJson, setExpandedJson] = useState<string | null>(null);

  if (entries.length === 0) return null;

  const latest = entries[0];
  const runningCount = entries.filter((e) => e.status === "running").length;
  const canUndo = undoStack.length > 0;

  async function copyShareUrl(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  return (
    <aside
      aria-label={t.agentHudLabel}
      data-agent-hud
      className="pointer-events-none fixed right-[max(0.75rem,var(--safe-right))] bottom-[calc(max(1rem,var(--safe-bottom))+3.5rem)] left-[max(0.75rem,var(--safe-left))] z-30 flex flex-col items-end gap-2 md:right-auto md:bottom-6 md:left-1/2 md:w-[26rem] md:-translate-x-1/2 md:items-center"
    >
      {drawerOpen && (
        <section
          aria-label={t.agentTraceTitle}
          data-agent-trace-drawer
          className="pointer-events-auto flex max-h-[62dvh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/96 text-slate-900 shadow-2xl backdrop-blur-md"
        >
          <header className="flex items-center justify-between gap-2 border-b border-slate-200/80 px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
                <Sparkles size={15} aria-hidden />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold leading-tight">
                  {t.agentTraceTitle}
                </h2>
                <p className="truncate text-[11px] text-slate-600">
                  {t.agentTraceSubtitle(entries.length)}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canUndo && (
                <button
                  type="button"
                  onClick={() => agentTraceStore.undoLast()}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Undo2 size={13} aria-hidden />
                  {t.agentUndo}
                </button>
              )}
              <button
                type="button"
                aria-label={t.agentClearTrace}
                onClick={() => agentTraceStore.clear()}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <Trash2 size={15} aria-hidden />
              </button>
              <button
                type="button"
                aria-label={t.closeWord}
                onClick={() => agentTraceStore.setDrawerOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X size={16} aria-hidden />
              </button>
            </div>
          </header>

          <ol className="divide-y divide-slate-100 overflow-y-auto px-3.5 py-2 text-xs">
            {entries.map((entry) => {
              const showJson = expandedJson === entry.id;
              return (
                <li key={entry.id} className="py-2.5 first:pt-1 last:pb-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <StatusIcon status={entry.status} />
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-900">
                        {entry.tool}
                      </code>
                      {entry.errorCode && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                          {entry.errorCode}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-500">
                      {entry.durationMs == null
                        ? t.agentRunning
                        : `${entry.durationMs} ms`}
                    </span>
                  </div>

                  <p className="mt-1 text-xs font-medium text-slate-800">
                    {entry.summary}
                  </p>

                  {entry.provenance.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {entry.provenance.map((badge, i) => (
                        <span
                          key={`${entry.id}-p-${i}`}
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${PROVENANCE_TONE[badge.kind]}`}
                        >
                          <span>{badge.label}</span>
                          {badge.detail && (
                            <span className="font-normal opacity-85">
                              · {badge.detail}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  )}

                  {entry.mapDiff.length > 0 && (
                    <dl className="mt-2 space-y-1 rounded-lg bg-slate-50 px-2.5 py-2 text-[11px]">
                      {entry.mapDiff.map((d, i) => (
                        <div
                          key={`${entry.id}-d-${i}`}
                          className="flex flex-wrap items-baseline gap-1.5"
                        >
                          <dt className="font-semibold text-slate-700">
                            {d.field}:
                          </dt>
                          <dd className="text-slate-600">
                            <span className="line-through opacity-70">
                              {d.before}
                            </span>{" "}
                            →{" "}
                            <span className="font-semibold text-slate-900">
                              {d.after}
                            </span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {entry.shareUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          void copyShareUrl(entry.id, entry.shareUrl ?? "")
                        }
                        className="inline-flex min-h-8 items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                      >
                        {copiedId === entry.id ? (
                          <Check size={12} aria-hidden />
                        ) : (
                          <Copy size={12} aria-hidden />
                        )}
                        {copiedId === entry.id
                          ? t.linkCopied
                          : t.agentCopyMapLink}
                      </button>
                    )}
                    {entry.outputPreview && (
                      <button
                        type="button"
                        aria-expanded={showJson}
                        onClick={() =>
                          setExpandedJson(showJson ? null : entry.id)
                        }
                        className="inline-flex min-h-8 items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                      >
                        {showJson ? t.agentHidePayload : t.agentInspectPayload}
                      </button>
                    )}
                  </div>

                  {showJson && entry.outputPreview && (
                    <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-2 font-mono text-[10px] leading-relaxed text-slate-100">
                      {entry.outputPreview}
                    </pre>
                  )}
                </li>
              );
            })}
          </ol>

          <footer className="border-t border-slate-100 bg-slate-50/90 px-3.5 py-2 text-[11px] text-slate-600">
            {t.agentLocalPrivacyNote}
          </footer>
        </section>
      )}

      <output
        aria-live="polite"
        className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full border border-slate-200/90 bg-white/95 p-1 pl-3 text-slate-900 shadow-lg backdrop-blur-md"
      >
        <button
          type="button"
          data-agent-pill
          aria-expanded={drawerOpen}
          onClick={() => agentTraceStore.toggleDrawer()}
          className="flex min-h-10 min-w-0 items-center gap-2 pr-1 text-left"
        >
          {runningCount > 0 ? (
            <Loader2
              size={15}
              aria-hidden
              className="shrink-0 animate-spin text-sky-600"
            />
          ) : (
            <Sparkles size={15} aria-hidden className="shrink-0 text-sky-600" />
          )}
          <span className="truncate text-xs font-semibold">
            {runningCount > 0 ? t.agentWorking(latest.title) : latest.summary}
          </span>
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
            {t.agentStepsCount(entries.length)}
          </span>
          {drawerOpen ? (
            <ChevronDown
              size={15}
              aria-hidden
              className="shrink-0 text-slate-500"
            />
          ) : (
            <ChevronUp
              size={15}
              aria-hidden
              className="shrink-0 text-slate-500"
            />
          )}
        </button>

        {canUndo && (
          <button
            type="button"
            data-agent-undo
            onClick={() => agentTraceStore.undoLast()}
            className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Undo2 size={13} aria-hidden />
            {t.agentUndo}
          </button>
        )}
      </output>
    </aside>
  );
}

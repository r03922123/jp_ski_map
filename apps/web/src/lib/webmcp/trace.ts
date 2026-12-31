/**
 * In-memory reactive store for interpretable WebMCP agent activity.
 *
 * Captures every tool invocation's lifecycle, latency, data provenance badges,
 * map state diffs, and one-tap Undo snapshots. Stays strictly in memory for the
 * current tab session (never persisted or sent to any server).
 */

import { useSyncExternalStore } from "react";

export type ProvenanceKind =
  | "reported"
  | "model"
  | "published"
  | "expected"
  | "local"
  | "catalog"
  | "routing";

export type ProvenanceBadge = {
  kind: ProvenanceKind;
  label: string;
  detail?: string;
};

export type MapStateDiff = {
  field: string;
  before: string;
  after: string;
};

export type TraceStatus = "running" | "done" | "error" | "cancelled";

export type AgentTraceEntry = {
  id: string;
  tool: string;
  title: string;
  status: TraceStatus;
  startedAt: number;
  durationMs: number | null;
  summary: string;
  input: Record<string, unknown>;
  outputPreview?: string;
  provenance: ProvenanceBadge[];
  mapDiff: MapStateDiff[];
  shareUrl?: string;
  errorCode?: string;
};

export type UndoAction = {
  id: string;
  label: string;
  restore: () => void;
};

export type AgentTraceState = {
  entries: AgentTraceEntry[];
  drawerOpen: boolean;
  undoStack: UndoAction[];
};

const MAX_ENTRIES = 24;
const MAX_UNDO = 10;

let state: AgentTraceState = {
  entries: [],
  drawerOpen: false,
  undoStack: [],
};

let seq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function setState(updater: (prev: AgentTraceState) => AgentTraceState) {
  state = updater(state);
  emit();
}

export const agentTraceStore = {
  getSnapshot: (): AgentTraceState => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  beginCall(
    tool: string,
    title: string,
    input: Record<string, unknown>,
  ): string {
    const id = `webmcp-${++seq}`;
    const entry: AgentTraceEntry = {
      id,
      tool,
      title,
      status: "running",
      startedAt: Date.now(),
      durationMs: null,
      summary: title,
      input,
      provenance: [],
      mapDiff: [],
    };
    setState((prev) => ({
      ...prev,
      entries: [entry, ...prev.entries].slice(0, MAX_ENTRIES),
    }));
    return id;
  },

  finishCall(
    id: string,
    patch: {
      status: Exclude<TraceStatus, "running">;
      summary: string;
      outputPreview?: string;
      provenance?: ProvenanceBadge[];
      mapDiff?: MapStateDiff[];
      shareUrl?: string;
      errorCode?: string;
    },
  ) {
    const now = Date.now();
    setState((prev) => ({
      ...prev,
      entries: prev.entries.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              status: patch.status,
              durationMs: Math.max(0, now - entry.startedAt),
              summary: patch.summary,
              outputPreview: patch.outputPreview,
              provenance: patch.provenance ?? entry.provenance,
              mapDiff: patch.mapDiff ?? entry.mapDiff,
              shareUrl: patch.shareUrl ?? entry.shareUrl,
              errorCode: patch.errorCode,
            }
          : entry,
      ),
    }));
  },

  pushUndo(label: string, restore: () => void) {
    const id = `undo-${++seq}`;
    setState((prev) => ({
      ...prev,
      undoStack: [{ id, label, restore }, ...prev.undoStack].slice(0, MAX_UNDO),
    }));
  },

  undoLast(): boolean {
    const [top, ...rest] = state.undoStack;
    if (!top) return false;
    setState((prev) => ({ ...prev, undoStack: rest }));
    top.restore();
    return true;
  },

  setDrawerOpen(open: boolean) {
    if (state.drawerOpen === open) return;
    setState((prev) => ({ ...prev, drawerOpen: open }));
  },

  toggleDrawer() {
    setState((prev) => ({ ...prev, drawerOpen: !prev.drawerOpen }));
  },

  clear() {
    setState(() => ({ entries: [], drawerOpen: false, undoStack: [] }));
  },
};

const SERVER_SNAPSHOT: AgentTraceState = {
  entries: [],
  drawerOpen: false,
  undoStack: [],
};

export function useAgentTrace(): AgentTraceState {
  return useSyncExternalStore(
    agentTraceStore.subscribe,
    agentTraceStore.getSnapshot,
    () => SERVER_SNAPSHOT,
  );
}

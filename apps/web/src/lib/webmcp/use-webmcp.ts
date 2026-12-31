"use client";

/**
 * React hook that registers Hakuba Ski Map's 8 WebMCP tools on `document.modelContext`
 * while `MapShell` is mounted. Uses a ref bridge so tool registrations stay stable
 * across renders and never churn the browser's tool registry.
 */

import { useEffect, useRef } from "react";
import { registerWebMcpTools } from "@/lib/webmcp/protocol";
import {
  type ControlMapPatch,
  createWebMcpTools,
  type LiveMapContextSnapshot,
  type LiveMapController,
} from "@/lib/webmcp/tools";
import { agentTraceStore } from "@/lib/webmcp/trace";

export type UseWebMcpArgs = {
  /** Only register once initial URL/saved-state hydration is complete. */
  enabled?: boolean;
  getContext: () => LiveMapContextSnapshot;
  applyControl: (
    patch: ControlMapPatch,
  ) => ReturnType<LiveMapController["applyControl"]>;
  resetView: (
    keepOrigin: boolean,
  ) => ReturnType<LiveMapController["resetView"]>;
};

export function useWebMcp(args: UseWebMcpArgs) {
  const argsRef = useRef(args);
  argsRef.current = args;
  const enabled = args.enabled ?? true;

  useEffect(() => {
    if (!enabled) return;
    const controller: LiveMapController = {
      getContext: () => argsRef.current.getContext(),
      applyControl: (patch) => argsRef.current.applyControl(patch),
      resetView: (keepOrigin) => argsRef.current.resetView(keepOrigin),
    };
    const tools = createWebMcpTools({ controller });
    return registerWebMcpTools(tools, {
      onCancel: (toolName) => {
        const running = agentTraceStore
          .getSnapshot()
          .entries.find((e) => e.tool === toolName && e.status === "running");
        if (running) {
          agentTraceStore.finishCall(running.id, {
            status: "cancelled",
            summary: `${running.title} cancelled by browser`,
          });
        }
      },
    });
  }, [enabled]);
}

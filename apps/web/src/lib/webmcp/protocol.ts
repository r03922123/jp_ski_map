/**
 * W3C WebMCP browser adapter (Chrome 148–160+ `document.modelContext`, with legacy
 * `navigator.modelContext` fallback).
 *
 * Isolates all browser-specific draft API differences behind feature detection so the
 * rest of the app depends only on our stable `WebMcpToolDefinition` contract.
 * See `docs/specs/SPEC-webmcp.md`.
 */

export type JsonSchema = Record<string, unknown>;

/**
 * Standard W3C WebMCP tool annotations (Chrome 149–156+).
 * Every tool explicitly declares its risk & provenance posture.
 */
export type WebMcpToolAnnotations = {
  /** True when the tool only reads data and does not change UI or server state. */
  readOnlyHint: boolean;
  /** True only for high-stakes or irreversible actions (always false in Hakuba Ski Map). */
  consequentialHint?: boolean;
  /** True when tool output includes third-party text (OSM/Photon/resort feeds). */
  untrustedContentHint?: boolean;
  /** True only for developer-only diagnostic tools. */
  debugging?: boolean;
};

export type WebMcpExecuteContext = {
  signal?: AbortSignal;
};

export type WebMcpToolDefinition<
  TInput extends Record<string, unknown> = Record<string, unknown>,
  TOutput = unknown,
> = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  annotations: WebMcpToolAnnotations;
  execute: (
    input: TInput,
    context?: WebMcpExecuteContext,
  ) => Promise<TOutput> | TOutput;
};

export type WebMcpErrorCode =
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_UNAVAILABLE"
  | "NOT_FOUND"
  | "NO_DATA"
  | "SERVICE_ENDED"
  | "OUT_OF_SCOPE"
  | "INVALID_INPUT";

export type WebMcpErrorResult = {
  ok: false;
  code: WebMcpErrorCode;
  message: string;
  nextStep: string;
  retryAfterSeconds?: number;
};

export function webMcpError(
  code: WebMcpErrorCode,
  message: string,
  nextStep: string,
  retryAfterSeconds?: number,
): WebMcpErrorResult {
  return {
    ok: false,
    code,
    message,
    nextStep,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}

/** Minimal structural typing for Chrome's experimental `document.modelContext`. */
export type BrowserModelContext = {
  registerTool: (
    tool: {
      name: string;
      title?: string;
      description: string;
      inputSchema?: JsonSchema;
      outputSchema?: JsonSchema;
      annotations?: WebMcpToolAnnotations;
      execute: (
        input: Record<string, unknown>,
        context?: WebMcpExecuteContext,
      ) => Promise<unknown> | unknown;
    },
    options?: { signal?: AbortSignal },
  ) => Promise<void> | void;
  unregisterTool?: (name: string) => void;
  waitForToolsUntil?: (promise: Promise<unknown>) => void;
  addEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ) => void;
  removeEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: EventListenerOptions | boolean,
  ) => void;
};

type ModelContextHost = {
  modelContext?: BrowserModelContext;
};

export type WebMcpSupport = {
  supported: boolean;
  api: "document.modelContext" | "navigator.modelContext" | "none";
  supportsWaitForToolsUntil: boolean;
};

/** Resolve `document.modelContext` (Chrome 150+) with fallback to `navigator.modelContext`. */
export function getBrowserModelContext(): {
  context: BrowserModelContext | null;
  support: WebMcpSupport;
} {
  if (typeof document !== "undefined") {
    const docMc = (document as Document & ModelContextHost).modelContext;
    if (docMc && typeof docMc.registerTool === "function") {
      return {
        context: docMc,
        support: {
          supported: true,
          api: "document.modelContext",
          supportsWaitForToolsUntil:
            typeof docMc.waitForToolsUntil === "function",
        },
      };
    }
  }
  if (typeof navigator !== "undefined") {
    const navMc = (navigator as Navigator & ModelContextHost).modelContext;
    if (navMc && typeof navMc.registerTool === "function") {
      return {
        context: navMc,
        support: {
          supported: true,
          api: "navigator.modelContext",
          supportsWaitForToolsUntil:
            typeof navMc.waitForToolsUntil === "function",
        },
      };
    }
  }
  return {
    context: null,
    support: {
      supported: false,
      api: "none",
      supportsWaitForToolsUntil: false,
    },
  };
}

export function detectWebMcpSupport(): WebMcpSupport {
  return getBrowserModelContext().support;
}

/**
 * Registers a list of WebMCP tools with the browser's ModelContext API, using
 * AbortController lifecycle management (Chrome 148+) and `waitForToolsUntil` (Chrome 160+).
 * Returns a cleanup callback that cleanly unregisters all tools on unmount.
 */
export function registerWebMcpTools(
  tools: readonly WebMcpToolDefinition[],
  listeners?: {
    onActivated?: (toolName: string) => void;
    onCancel?: (toolName: string) => void;
  },
): () => void {
  const { context } = getBrowserModelContext();
  if (!context) return () => {};

  const controller = new AbortController();
  const { signal } = controller;

  const registration = Promise.allSettled(
    tools.map((tool) =>
      Promise.resolve(
        context.registerTool(
          {
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
            annotations: tool.annotations,
            execute: (input, ctx) => tool.execute(input ?? {}, ctx),
          },
          { signal },
        ),
      ),
    ),
  );

  // Chrome 160+: tell browser agents to wait until async registration settles.
  context.waitForToolsUntil?.(registration);

  const cleanups: (() => void)[] = [];
  if (listeners?.onActivated || listeners?.onCancel) {
    const bindEvent = (
      type: "toolactivated" | "toolcancel",
      handler?: (name: string) => void,
    ) => {
      if (!handler) return;
      const target =
        typeof context.addEventListener === "function" && `on${type}` in context
          ? context
          : typeof window !== "undefined"
            ? window
            : null;
      if (!target?.addEventListener) return;
      const wrapped: EventListener = (evt) => {
        const name = (evt as Event & { toolName?: string }).toolName;
        if (typeof name === "string") handler(name);
      };
      target.addEventListener(type, wrapped, { signal });
      cleanups.push(() => target.removeEventListener?.(type, wrapped));
    };
    bindEvent("toolactivated", listeners.onActivated);
    bindEvent("toolcancel", listeners.onCancel);
  }

  return () => {
    controller.abort();
    for (const tool of tools) {
      try {
        context.unregisterTool?.(tool.name);
      } catch {
        // Already unregistered via AbortSignal.
      }
    }
    for (const cleanup of cleanups) cleanup();
  };
}

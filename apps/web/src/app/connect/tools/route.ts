import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export type RegisteredMcpTool = {
  name: string;
  title?: string;
  description: string;
};

async function fetchLiveMcpTools(
  mcpUrl: string,
): Promise<RegisteredMcpTool[] | null> {
  try {
    const res = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      result?: {
        tools?: {
          name?: string;
          title?: string;
          description?: string;
          annotations?: { title?: string };
        }[];
      };
    };
    const tools = json.result?.tools;
    if (!Array.isArray(tools) || tools.length === 0) return null;
    return tools
      .filter(
        (
          t,
        ): t is {
          name: string;
          description?: string;
          title?: string;
          annotations?: { title?: string };
        } => typeof t.name === "string",
      )
      .map((t) => ({
        name: t.name,
        title: t.title ?? t.annotations?.title,
        description: (t.description ?? "").split("\n")[0]?.trim() ?? "",
      }));
  } catch {
    return null;
  }
}

/**
 * Fallback when the local MCP server process isn't running during dev/build:
 * dynamically inspects the actual @public_tool(...) registrations in server.py
 * rather than hard-coding a tool list.
 */
async function parseServerRegistrations(): Promise<RegisteredMcpTool[]> {
  const candidates = [
    path.resolve(process.cwd(), "../../services/mcp/src/hakuba_mcp/server.py"),
    path.resolve(process.cwd(), "services/mcp/src/hakuba_mcp/server.py"),
  ];
  let source = "";
  for (const candidate of candidates) {
    try {
      source = await readFile(candidate, "utf8");
      break;
    } catch {
      // try next path
    }
  }
  if (!source) return [];

  const tools: RegisteredMcpTool[] = [];
  const pattern =
    /@public_tool\("([^"]+)"\)\s*\ndef\s+([a-zA-Z0-9_]+)\([\s\S]*?\)\s*->[^:]+:\s*\n\s*"""([\s\S]*?)"""/g;
  for (const match of source.matchAll(pattern)) {
    const [, title, name, doc] = match;
    const firstLine = doc.trim().split("\n")[0]?.trim() ?? "";
    tools.push({ name, title, description: firstLine });
  }
  return tools;
}

/** Not under /api: vercel.json sends all of /api to the FastAPI service. */
export async function GET() {
  // set on Vercel, where server.py isn't part of this service's files
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const mcpUrl =
    process.env.MCP_URL ??
    (site
      ? `https://${site}/mcp`
      : process.env.NODE_ENV === "development"
        ? "http://127.0.0.1:8011/mcp"
        : "");

  if (mcpUrl) {
    const live = await fetchLiveMcpTools(mcpUrl);
    if (live && live.length > 0) {
      return NextResponse.json(
        { source: "live", tools: live },
        // the public MCP is rate limited: one listing an hour serves everyone
        { headers: { "Cache-Control": "public, s-maxage=3600" } },
      );
    }
  }

  const parsed = await parseServerRegistrations();
  return NextResponse.json({ source: "server-registry", tools: parsed });
}

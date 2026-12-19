"use client";

import { Check, Copy, MountainSnow } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export default function ConnectPage() {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("Copy URL");
  const field = useRef<HTMLInputElement>(null);
  useEffect(
    () =>
      setUrl(
        new URL(
          "/mcp",
          process.env.NODE_ENV === "development"
            ? "http://127.0.0.1:8011"
            : window.location.origin,
        ).href,
      ),
    [],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Copied");
    } catch {
      field.current?.select();
      setStatus("Copy the selected URL manually");
    }
  }

  return (
    <main className="h-dvh overflow-y-auto bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-lg px-4 py-8 sm:py-16">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-semibold text-primary"
        >
          <MountainSnow aria-hidden /> Hakuba Ski Map
        </Link>
        <h1 className="mt-7 text-3xl font-bold tracking-tight">
          Connect an AI assistant
        </h1>
        <p className="mt-3 text-slate-700">
          Give your assistant access to seven read-only tools for places,
          walking routes, snow, resorts and shuttle schedules in Hakuba Valley.
        </p>
        <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="font-bold">Add a remote MCP server</h2>
          <p className="mt-2 text-sm text-slate-700">
            In a compatible app, choose Streamable HTTP and set authentication
            to None.
          </p>
          {process.env.NODE_ENV === "development" && (
            <p className="mt-2 text-sm">
              Local test server only. Open this page on the live map for a
              public URL.
            </p>
          )}
          <label className="mt-5 block text-sm font-semibold">
            Server URL
            <input
              ref={field}
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
              className="mt-1 w-full rounded-lg border p-3 font-mono text-xs font-normal"
            />
          </label>
          <button
            type="button"
            disabled={!url}
            onClick={copy}
            aria-live="polite"
            className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 font-semibold text-white"
          >
            {status === "Copied" ? (
              <Check aria-hidden size={18} />
            ) : (
              <Copy aria-hidden size={18} />
            )}
            {status}
          </button>
        </section>
        <h2 className="mt-7 font-bold">Choose your chat app</h2>
        <div className="mt-2 space-y-3 text-sm">
          <p>
            <a
              className="font-semibold text-primary underline"
              href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp"
            >
              Claude
            </a>{" "}
            · Open Settings → Connectors → Add custom connector. Name it Hakuba,
            paste the URL and enable it in your chat.
          </p>
          <p>
            <a
              className="font-semibold text-primary underline"
              href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"
            >
              ChatGPT
            </a>{" "}
            · On the web, look for Settings → Apps → Create. Add Hakuba with the
            URL above and select it in a chat. Availability depends on your plan
            and workspace permissions.
          </p>
          <p>
            Other apps need support for remote MCP. Pasting the URL into a
            message alone won’t connect the tools.
          </p>
        </div>
        <h2 className="mt-7 font-bold">Try asking</h2>
        <blockquote className="mt-2 border-l-4 border-blue-500 pl-4 text-lg">
          “From Hotel Hakuba, compare walking and taking a shuttle to Happo-One
          tomorrow at 8 am Japan time.”
        </blockquote>
        <p className="mt-6 text-sm text-slate-600">
          Your assistant sends tool inputs such as place names and coordinates
          to Hakuba Ski Map. Use a nearby public landmark for privacy. Bus times
          are timetable estimates. Public access is rate limited.
        </p>
        <h2 className="mt-7 font-bold">Help and privacy</h2>
        <p className="mt-2 text-sm">
          Hakuba Ski Map is an independent trip planner by jie-hong-lin. If a
          tool is busy, wait a minute and retry. To report a problem, include
          the tool name and approximate time without your private location.
        </p>
        <div className="mt-4 flex flex-wrap gap-5 font-semibold text-primary">
          <a href="mailto:csam020410@gmail.com">Email support</a>
          <Link href="/privacy">Privacy policy</Link>
        </div>
      </div>
    </main>
  );
}

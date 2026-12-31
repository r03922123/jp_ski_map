"use client";

import { Check, Copy, MountainSnow, Wrench } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ClaudeHint } from "@/components/ClaudeHint";
import { LanguageToggle } from "@/components/LanguageToggle";
import { WebMcpConnectSection } from "@/components/WebMcpConnectSection";
import { useI18n } from "@/lib/i18n";

type RegisteredTool = {
  name: string;
  title?: string;
  description: string;
};

export default function ConnectPage() {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState<"idle" | "copied" | "manual">("idle");
  const [tools, setTools] = useState<RegisteredTool[] | null>(null);
  const [toolsError, setToolsError] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setUrl(
      new URL(
        "/mcp",
        process.env.NODE_ENV === "development"
          ? "http://127.0.0.1:8011"
          : window.location.origin,
      ).href,
    );
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/connect/tools")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fail"))))
      .then((data: { tools?: RegisteredTool[] }) => {
        if (!active) return;
        // the registry is never empty: no tools means the list could not be read
        if (Array.isArray(data.tools) && data.tools.length > 0)
          setTools(data.tools);
        else setToolsError(true);
      })
      .catch(() => {
        if (!active) return;
        setToolsError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("copied");
    } catch {
      field.current?.select();
      setCopied("manual");
    }
  }

  const copyLabel =
    copied === "copied"
      ? t.connectCopied
      : copied === "manual"
        ? t.connectCopyManual
        : t.connectCopyUrl;

  return (
    <main className="h-dvh overflow-y-auto bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-lg px-4 py-8 sm:py-16">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-2 font-semibold text-primary"
          >
            <MountainSnow aria-hidden /> {t.appTitle}
          </Link>
          <LanguageToggle />
        </div>
        <h1 className="mt-7 text-3xl font-bold tracking-tight">
          {t.connectTitle}
        </h1>
        <p className="mt-3 text-slate-700">
          {t.connectSubtitle(tools?.length ?? null)}
        </p>
        <div className="mt-5">
          <ClaudeHint />
        </div>
        <WebMcpConnectSection />
        <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="font-bold">{t.connectManualSetup}</h2>
          <p className="mt-2 text-sm text-slate-700">{t.connectManualDesc}</p>
          {process.env.NODE_ENV === "development" && (
            <p className="mt-2 text-sm">{t.connectDevNote}</p>
          )}
          <label className="mt-5 block text-sm font-semibold">
            {t.connectServerUrl}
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
            {copied === "copied" ? (
              <Check aria-hidden size={18} />
            ) : (
              <Copy aria-hidden size={18} />
            )}
            {copyLabel}
          </button>
        </section>

        <section
          aria-labelledby="mcp-tools-heading"
          data-mcp-tools-list
          className="mt-6 rounded-3xl bg-white p-5 shadow-sm"
        >
          <h2
            id="mcp-tools-heading"
            className="flex items-center gap-2 font-bold"
          >
            <Wrench size={16} aria-hidden />
            {t.connectRegisteredTools}
            {tools && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                {tools.length}
              </span>
            )}
          </h2>
          {toolsError ? (
            <p className="mt-2 text-sm text-destructive">
              {t.connectToolsError}
            </p>
          ) : tools === null ? (
            <p className="mt-2 text-sm text-slate-600">
              {t.connectToolsLoading}
            </p>
          ) : (
            <ul className="mt-3 divide-y text-sm">
              {tools.map((tool) => (
                <li key={tool.name} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-900">
                      {tool.name}
                    </code>
                    {tool.title && (
                      <span className="font-medium text-slate-800">
                        {tool.title}
                      </span>
                    )}
                  </div>
                  {tool.description && (
                    <p className="mt-0.5 text-xs text-slate-600">
                      {tool.description}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <h2 className="mt-7 font-bold">{t.connectChooseChatApp}</h2>
        <div className="mt-2 space-y-3 text-sm">
          <p>
            <a
              className="font-semibold text-primary underline"
              href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"
            >
              ChatGPT
            </a>{" "}
            · {t.connectChatGptDesc}
          </p>
          <p>{t.connectOtherApps}</p>
        </div>
        <h2 className="mt-7 font-bold">{t.connectTryAsking}</h2>
        <blockquote className="mt-2 border-l-4 border-blue-500 pl-4 text-lg">
          {t.connectSamplePrompt}
        </blockquote>
        <p className="mt-6 text-sm text-slate-600">{t.connectPrivacyNote}</p>
        <h2 className="mt-7 font-bold">{t.connectHelpPrivacy}</h2>
        <p className="mt-2 text-sm">{t.connectAbout}</p>
        <div className="mt-4 flex flex-wrap gap-5 font-semibold text-primary">
          <a href="mailto:csam020410@gmail.com">{t.emailSupport}</a>
          <Link href="/privacy">{t.privacyPolicy}</Link>
        </div>
      </div>
    </main>
  );
}

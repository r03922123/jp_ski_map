"use client";

import { cn } from "cn";
import { Share } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * Shares a page's address with a line of text: the phone's share sheet, else the clipboard. For
 * a resort outside the valley, which has no picture to share (SPEC-share-cards).
 */
export function ShareLink({
  title,
  text,
  path,
  className,
}: {
  title: string;
  text: string;
  /** on this site, from its root */
  path: string;
  className?: string;
}) {
  const { t } = useI18n();
  const [said, setSaid] = useState<string | null>(null);
  const share = async () => {
    const url = `${window.location.origin}${path}`;
    if (navigator.share) {
      // closing the phone's share sheet is an answer, not an error
      await navigator.share({ title, text, url }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setSaid(t.linkCopied);
    } catch {
      setSaid(url); // clipboard blocked: show the link
    }
  };
  return (
    <>
      <button
        type="button"
        data-share-link
        aria-label={t.shareResort}
        onClick={share}
        className={cn("grid size-11 place-items-center", className)}
      >
        <Share aria-hidden="true" className="size-[18px]" />
      </button>
      {said && (
        <output className="col-span-full block px-5 text-xs break-all">
          {said}
        </output>
      )}
    </>
  );
}

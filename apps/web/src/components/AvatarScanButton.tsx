"use client";

import { Camera, RotateCcw, X } from "lucide-react";
import { useRef, useState } from "react";
import { Hero } from "@/components/HeroMarker";
import { ApiError, generateAvatar } from "@/lib/api";
import { useBackToClose } from "@/lib/back-close";
import { setRiderAvatar, useRider } from "@/lib/game/rider";

const MAX_UPLOAD_DIM = 512;

export async function resizePhotoToJpeg(file: File): Promise<Blob> {
  if (typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(
        1,
        MAX_UPLOAD_DIM / Math.max(bitmap.width, bitmap.height),
      );
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.85),
      );
      return blob ?? file;
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429 || err.code === "rate_limited") {
      return "Too many scans — please try again in an hour.";
    }
    if (err.status === 503 || err.code === "avatar_unavailable") {
      return "Avatar generator is not configured on this server.";
    }
    if (err.status === 401) {
      return "Access code required for avatar scan.";
    }
    if (err.status === 413) {
      return "Photo is too large — try a smaller image.";
    }
  }
  return "Could not generate avatar. Please try again.";
}

export function AvatarScanButton({
  resizePhoto = resizePhotoToJpeg,
}: {
  resizePhoto?: (file: File) => Promise<Blob>;
}) {
  const rider = useRider();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useBackToClose(open, () => {
    if (!busy) setOpen(false);
  });

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const payload = await resizePhoto(file);
      const dataUrl = await generateAvatar(payload, note);
      setRiderAvatar(dataUrl);
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="Rider avatar"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="surface flex h-11 w-11 items-center justify-center rounded-full border bg-background shadow-md hover:bg-muted"
      >
        <Hero pose="idle" alt="" scale={1} />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
          <button
            type="button"
            aria-label="Close avatar backdrop"
            tabIndex={-1}
            disabled={busy}
            onClick={() => setOpen(false)}
            className="fixed inset-0 bg-black/30"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Customize rider avatar"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !busy) setOpen(false);
            }}
            className="relative z-10 flex max-h-[85dvh] w-full max-w-sm flex-col gap-3 overflow-y-auto rounded-t-2xl bg-background p-4 pb-[calc(1rem+var(--safe-bottom))] shadow-xl outline-none md:rounded-2xl md:pb-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-base font-semibold">Rider avatar</span>
              <button
                type="button"
                aria-label="Close avatar dialog"
                disabled={busy}
                onClick={() => setOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted disabled:opacity-50"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-muted/60">
                <Hero pose="idle" alt="Current rider avatar" scale={2} />
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Your photo is sent to Gemini to generate a pixel-art avatar and
                is not stored.
              </p>
            </div>

            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}

            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="user"
              aria-label="Upload selfie"
              className="sr-only"
              onChange={handleFileChange}
            />

            <input
              type="text"
              value={note}
              maxLength={120}
              disabled={busy}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional: e.g. orange jacket, snowboard"
              aria-label="Character details"
              className="h-10 w-full rounded-xl border bg-background px-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => inputRef.current?.click()}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
              >
                <Camera className="size-4" aria-hidden="true" />
                {busy ? "Generating…" : "Scan avatar"}
              </button>

              {rider.avatarDataUrl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setRiderAvatar(undefined);
                    setError(null);
                  }}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-full border px-4 text-sm font-medium hover:bg-muted disabled:opacity-60"
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Reset to default
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

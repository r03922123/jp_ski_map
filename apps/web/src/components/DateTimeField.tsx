"use client";

import { type ComponentProps, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * A native date and time box. The browser writes its value in the browser's own language
 * (12/22/2026 in a US Chrome) and no attribute changes that, so where the page's language
 * has its own format, that text covers the value until the box is being edited.
 */
export function DateTimeField({
  className,
  onFocus,
  onBlur,
  ...props
}: Omit<ComponentProps<"input">, "type" | "value"> & { value: string }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const text = editing ? "" : (t.dateTimeText?.(props.value) ?? "");
  return (
    <span className="relative block">
      <input
        {...props}
        type="datetime-local"
        className={cn(className, text && "min-w-52 text-transparent")}
        onFocus={(e) => {
          setEditing(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setEditing(false);
          onBlur?.(e);
        }}
      />
      {text && (
        // a screen reader reads the box's own value
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-2 flex items-center tabular-nums"
        >
          {text}
        </span>
      )}
    </span>
  );
}

"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

/**
 * `navigator.clipboard` is the right API but it is refused in plenty of real
 * situations — an insecure origin, a restrictive permissions policy, an
 * embedded browser. Fall back to a hidden textarea plus `execCommand`, which
 * is deprecated but still works where the modern call is blocked.
 */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall through to the legacy path.
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();

  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

/**
 * Shows a truncated trace ID and copies the full one on click. A client
 * component so the two report pages can stay server-rendered.
 */
export function CopyTraceId({
  className,
  traceId,
}: {
  className?: string;
  traceId: string;
}) {
  const [copied, setCopied] = useState(false);

  // Reset the tick, and clear the timer if the row unmounts first.
  useEffect(() => {
    if (!copied) return;

    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <button
      className={cn(
        "group/copy inline-flex items-center gap-1.5 rounded px-1 py-0.5 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground",
        className,
      )}
      onClick={async () => {
        if (await copyText(traceId)) {
          setCopied(true);
        } else {
          // Say so rather than looking like nothing happened.
          toast.error("Could not copy — select the ID and copy manually", {
            description: traceId,
          });
        }
      }}
      title={`Copy ${traceId}`}
      type="button"
    >
      {traceId.slice(0, 8)}…
      {copied ? (
        <Check className="size-3 text-emerald-600" />
      ) : (
        <Copy className="size-3 opacity-0 transition-opacity group-hover/copy:opacity-100" />
      )}
    </button>
  );
}

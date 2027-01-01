"use client";

import { useState } from "react";
import type { ReactNode } from "react";

export function CopyButton({
  value,
  label = "Копировать",
  description,
}: {
  value: string;
  label?: ReactNode;
  description?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button type="button" onClick={copy} className="linkbtn" title={description}
      aria-label={description && (copied ? "Скопировано" : description)}>
      {description ? <>{label}<span aria-hidden>{copied ? "✓" : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1" />
      </svg>}</span></> : copied ? "Скопировано" : label}
    </button>
  );
}

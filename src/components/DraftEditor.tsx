"use client";

import { useState } from "react";

interface DraftEditorProps {
  initialBody: string;
  /** Called when the founder edits the text, debounced by the caller if needed. */
  onChange?: (body: string) => void;
  /**
   * Called when the founder clicks Copy. This only writes to the OS
   * clipboard — it never sends anything to Reddit. Posting happens by
   * hand in Reddit's own interface, after this.
   */
  onCopy?: (body: string) => void;
}

/**
 * Editable textarea for a suggested reply, plus a copy-to-clipboard
 * button. This component has no knowledge of Reddit's API and contains
 * no code path that posts anything anywhere. Copy is the single most
 * important action on the whole review screen — it gets full-width,
 * high-contrast, unmissable treatment.
 */
export function DraftEditor({ initialBody, onChange, onCopy }: DraftEditorProps) {
  const [body, setBody] = useState(initialBody);
  const [copied, setCopied] = useState(false);

  const wordCount = body.trim() ? body.trim().split(/\s+/).length : 0;
  const outOfRange = wordCount < 80 || wordCount > 150;

  const handleChange = (value: string) => {
    setBody(value);
    onChange?.(value);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      onCopy?.(body);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API can fail (permissions, insecure context); the
      // founder can still select-and-copy the textarea manually.
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <textarea
        value={body}
        onChange={(e) => handleChange(e.target.value)}
        rows={8}
        aria-label="Draft reply text"
        className="w-full rounded-md border border-line bg-surface p-3 text-sm leading-relaxed text-ink focus:border-accent focus:outline-none"
      />
      <div className="flex items-center justify-between gap-3">
        <span className={`tnum text-xs ${outOfRange ? "text-grade-fair" : "text-ink-muted"}`}>
          {wordCount} words {outOfRange ? "(target 80–150)" : ""}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className={`rounded-md px-5 py-2.5 text-sm font-semibold transition-colors ${
            copied ? "bg-grade-gem text-white" : "bg-accent text-accent-ink hover:opacity-90"
          }`}
        >
          {copied ? "Copied ✓" : "Copy draft"}
        </button>
      </div>
      <p className="text-xs text-ink-muted">
        Copies to your clipboard only. Paste and post it yourself on Reddit — this tool never posts
        for you.
      </p>
    </div>
  );
}

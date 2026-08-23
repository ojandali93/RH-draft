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
 * no code path that posts anything anywhere.
 */
export function DraftEditor({ initialBody, onChange, onCopy }: DraftEditorProps) {
  const [body, setBody] = useState(initialBody);
  const [copied, setCopied] = useState(false);

  const wordCount = body.trim() ? body.trim().split(/\s+/).length : 0;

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
        className="w-full rounded-md border border-neutral-300 p-3 text-sm leading-relaxed focus:border-neutral-500 focus:outline-none"
      />
      <div className="flex items-center justify-between">
        <span
          className={`text-xs ${
            wordCount < 80 || wordCount > 150
              ? "text-amber-600"
              : "text-neutral-500"
          }`}
        >
          {wordCount} words {wordCount < 80 || wordCount > 150 ? "(target 80–150)" : ""}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-xs text-neutral-400">
        Copies to your clipboard only. Paste and post it yourself on Reddit —
        this tool never posts for you.
      </p>
    </div>
  );
}

"use client";

import { useEffect } from "react";

/**
 * App-wide fallback for anything that throws past a page's own error
 * handling (e.g. a Server Action invoked directly from a <form action>,
 * which Next.js routes here rather than to a catch block). Not a
 * replacement for the structured { error, detail? } responses every
 * /api/* route returns — this only catches what those can't.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[error boundary]", error);
  }, [error]);

  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-danger bg-danger-wash px-6 py-10 text-center">
      <p className="text-sm font-medium text-danger">Something went wrong.</p>
      <p className="max-w-md text-sm text-ink-muted">{error.message || "An unexpected error occurred."}</p>
      <button
        onClick={reset}
        className="rounded-md border border-line px-4 py-2 text-sm font-medium hover:bg-surface-sunk"
      >
        Try again
      </button>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";

interface AgeProps {
  /** ISO timestamp the age is measured from. */
  since: string;
  className?: string;
}

function formatAge(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

/**
 * A live "how long ago" counter that actually counts up on screen rather
 * than freezing at whatever the server rendered — the founder is often
 * deciding whether a post is worth still responding to, and a stale
 * "3m ago" that's really been 20 minutes is misleading. Ticks slowly
 * (30s) since sub-second precision would never be visible past the
 * seconds column and would just burn a timer for no visible benefit.
 */
export function Age({ since, className }: AgeProps) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const sinceMs = new Date(since).getTime();
  // Render the server-safe static age on the first paint (now === null,
  // before the effect runs) so hydration matches; start ticking after.
  const displayMs = now === null ? Date.now() - sinceMs : now - sinceMs;

  return (
    // The exact text is inherently non-deterministic between the
    // server-rendered timestamp and the client's hydration-time clock
    // (and then ticks every 30s after) — same category as React's own
    // "current time" example for suppressHydrationWarning.
    <span
      className={`tnum ${className ?? ""}`}
      title={new Date(since).toLocaleString()}
      suppressHydrationWarning
    >
      {formatAge(displayMs)}
    </span>
  );
}

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GradeBadge } from "@/components/GradeBadge";
import { DraftEditor } from "@/components/DraftEditor";
import { StatusPill } from "@/components/StatusPill";
import type { CardAnalysis, Draft, Submission } from "@/types";
// Type-only: lib/grading/client.ts signs in as a service user with
// server-only credentials and must never be bundled into client code.
import type { GradingReport } from "@/lib/grading/client";
import { markDraftCopied, markPosted, saveEditedDraft, skipSubmission } from "./actions";

interface ReviewClientProps {
  submission: Submission;
  analysis: CardAnalysis | null;
  report: GradingReport | null;
  draft: Draft | null;
  /** Short-lived signed URLs (dq-cards is private — never a public URL). */
  images: Array<{ path: string; url: string }>;
  /** True once dq_analyses has sat at "processing" for 5+ minutes — see page.tsx. */
  isStranded: boolean;
}

/** 3s for the first 30s (grading usually isn't done yet, but check often
 * in case it is), then back off to 10s — no reason to hammer the report
 * table once we're well into the normal 30–120s window. */
const FAST_POLL_MS = 3000;
const FAST_POLL_WINDOW_MS = 30_000;
const SLOW_POLL_MS = 10_000;
/** Stop polling altogether at 5 minutes — a background tab must never
 * poll forever. The server-side stranded check (page.tsx) takes over
 * from here on the next load. */
const POLL_GIVE_UP_MS = 5 * 60 * 1000;

/** Gemini typically finishes in this window — used only to drive the
 * progress bar's fill estimate, never to decide when to stop polling. */
const EXPECTED_MAX_MS = 120_000;

function parseApiError(status: number, body: { error?: string; detail?: string }): string {
  if (status === 429) {
    return (
      body.error ??
      "The grading API's rate limit was hit (200 requests / 15 minutes). Wait a few minutes and try again."
    );
  }
  return body.error ?? `Request failed (${status}).`;
}

export function ReviewClient({
  submission,
  analysis,
  report,
  draft,
  images,
  isStranded,
}: ReviewClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const [permalink, setPermalink] = useState("");
  const [zoomedUrl, setZoomedUrl] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const isProcessing = Boolean(analysis) && report?.status === "processing" && !isStranded;
  const pollStartRef = useRef<number>(Date.now());

  // Grading runs in the background for 30-120s — poll by re-fetching the
  // server component until the report finishes. Backs off from 3s to 10s
  // after 30s, and gives up entirely after 5 minutes so an abandoned
  // background tab doesn't poll forever (the server-side stranded check
  // takes over on the next real page load).
  useEffect(() => {
    if (!isProcessing) return;
    pollStartRef.current = Date.now();

    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const pollAge = Date.now() - pollStartRef.current;
      if (pollAge > POLL_GIVE_UP_MS) return;
      const delay = pollAge < FAST_POLL_WINDOW_MS ? FAST_POLL_MS : SLOW_POLL_MS;
      timer = setTimeout(() => {
        router.refresh();
        tick();
      }, delay);
    };
    tick();
    return () => clearTimeout(timer);
  }, [isProcessing, router]);

  // Drives the progress bar / elapsed-time readout, ticking every second
  // independent of the poll cadence above.
  useEffect(() => {
    if (!isProcessing || !analysis) return;
    const requestedAt = new Date(analysis.requested_at).getTime();
    const update = () => setElapsedMs(Date.now() - requestedAt);
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [isProcessing, analysis]);

  const runAnalyze = () => {
    setActionError(null);
    startTransition(async () => {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ submissionId: submission.id }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setActionError(parseApiError(res.status, body));
        return;
      }
      router.refresh();
    });
  };

  const runDraft = () => {
    if (!analysis) return;
    setActionError(null);
    startTransition(async () => {
      const res = await fetch("/api/draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ analysisId: analysis.id }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setActionError(parseApiError(res.status, body));
        return;
      }
      router.refresh();
    });
  };

  const handleMarkPosted = () => {
    if (!draft) return;
    startTransition(async () => {
      await markPosted(submission.id, draft.id, draft.edited_body ?? draft.body, permalink || null);
      router.refresh();
    });
  };

  const handleSkip = () => {
    startTransition(async () => {
      await skipSubmission(submission.id);
      router.push("/queue");
    });
  };

  const progressPct = Math.min(95, (elapsedMs / EXPECTED_MAX_MS) * 100);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);

  return (
    <div className="flex flex-col gap-6">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-2">
        <a
          href={submission.reddit_url}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-accent hover:underline"
        >
          {submission.reddit_url}
        </a>
        <h1 className="text-xl font-semibold">{submission.title || "Untitled submission"}</h1>
        {submission.author && <p className="text-sm text-ink-muted">by u/{submission.author}</p>}
        {(submission.card_name || submission.set_name) && (
          <p className="text-sm text-ink-muted">
            {[submission.card_name, submission.set_name].filter(Boolean).join(" · ")}
          </p>
        )}
        {submission.note && (
          <p className="rounded-md bg-surface-sunk p-3 text-sm text-ink">{submission.note}</p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        {/* ── Evidence zone ────────────────────────────────────────── */}
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-ink-muted">Evidence</h2>
          {images.length === 0 ? (
            <div className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-line text-sm text-ink-muted">
              No images on this submission
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {images.map(({ path, url }, i) => {
                const isFront = path === submission.front_path;
                const isBack = path === submission.back_path;
                const label = isFront ? "Front" : isBack ? "Back" : `Image ${i + 1}`;
                return (
                  <button
                    key={path}
                    type="button"
                    onClick={() => setZoomedUrl(url)}
                    className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-surface-sunk focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`${label} of the submitted card — tap to zoom`}
                      className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
                    />
                    {(isFront || isBack) && (
                      <span className="absolute left-1.5 top-1.5 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase text-accent-ink">
                        {label}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* ── Verdict zone ─────────────────────────────────────────── */}
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink-muted">Analysis</h2>
              {analysis && report && (
                <StatusPill
                  label={isStranded ? "Failed" : report.status === "processing" ? "Processing" : report.status === "completed" ? "Complete" : "Failed"}
                  tone={isStranded || report.status === "failed" ? "danger" : report.status === "completed" ? "success" : "info"}
                />
              )}
            </div>

            {!analysis && (
              <>
                <GradeBadge predictedGrade={null} subgrades={null} />
                <button
                  onClick={runAnalyze}
                  disabled={isPending || !submission.front_path || !submission.back_path}
                  className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:opacity-90 disabled:opacity-40"
                >
                  {isPending ? "Starting…" : "Run grading model"}
                </button>
                {(!submission.front_path || !submission.back_path) && (
                  <p className="text-xs text-ink-muted">
                    No front/back image chosen for this submission yet.
                  </p>
                )}
              </>
            )}

            {analysis && isProcessing && (
              <div className="flex flex-col gap-2">
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunk"
                  role="progressbar"
                  aria-valuenow={Math.round(progressPct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Grading progress"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p className="text-sm text-ink-muted">
                  Analyzing — this normally takes 30–120 seconds, so this is expected.{" "}
                  <span className="tnum">{elapsedSeconds}s</span> elapsed. This page checks back
                  automatically; you can leave and come back.
                </p>
              </div>
            )}

            {analysis && isStranded && (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-danger">
                  Grading never came back after 5 minutes — the backend job likely died mid-run.
                </p>
                <button
                  onClick={runAnalyze}
                  disabled={isPending}
                  className="self-start rounded-md border border-danger px-4 py-2 text-sm font-medium text-danger hover:bg-danger-wash disabled:opacity-40"
                >
                  {isPending ? "Starting…" : "Retry — start a fresh analysis"}
                </button>
              </div>
            )}

            {analysis && !isStranded && report?.status === "failed" && (
              <p className="text-sm text-danger">
                Grading failed: {report.recommendation_reason || "no reason given."}
              </p>
            )}

            {analysis && !isStranded && report?.status === "completed" && (
              <>
                <GradeBadge
                  predictedGrade={report.overall_score}
                  subgrades={{
                    centering: report.centering,
                    corners: report.corners,
                    edges: report.edges,
                    surface: report.surface,
                  }}
                  confidence={report.confidence}
                />
                {(report.strengths.length > 0 || report.issues.length > 0) && (
                  <div className="grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-2">
                    {report.strengths.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-grade-gem">
                          Strengths
                        </h3>
                        <ul className="flex flex-col gap-1 text-sm text-ink">
                          {report.strengths.map((s, i) => (
                            <li key={i} className="flex gap-1.5">
                              <span className="text-grade-gem" aria-hidden="true">
                                +
                              </span>
                              {s}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {report.issues.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-grade-weak">
                          Issues
                        </h3>
                        <ul className="flex flex-col gap-1 text-sm text-ink">
                          {report.issues.map((s, i) => (
                            <li key={i} className="flex gap-1.5">
                              <span className="text-grade-weak" aria-hidden="true">
                                −
                              </span>
                              {s}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
            <h2 className="text-sm font-semibold text-ink-muted">Draft reply</h2>
            {draft ? (
              <>
                <DraftEditor
                  initialBody={draft.edited_body ?? draft.body}
                  onChange={(body) => {
                    startTransition(() => saveEditedDraft(draft.id, body));
                  }}
                  onCopy={() => {
                    startTransition(() => markDraftCopied(draft.id));
                  }}
                />
                <div className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-end">
                  <label className="flex flex-1 flex-col gap-1 text-xs text-ink-muted">
                    Permalink (after you post it yourself)
                    <input
                      type="url"
                      value={permalink}
                      onChange={(e) => setPermalink(e.target.value)}
                      placeholder="https://reddit.com/r/PokeGrading/comments/.../"
                      className="rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-ink focus:border-accent focus:outline-none"
                    />
                  </label>
                  <button
                    onClick={handleMarkPosted}
                    disabled={isPending || submission.status === "posted"}
                    className="rounded-md border border-line px-4 py-2 text-sm font-medium hover:bg-surface-sunk disabled:opacity-40"
                  >
                    {submission.status === "posted" ? "Marked posted" : "Mark posted"}
                  </button>
                </div>
              </>
            ) : (
              <button
                onClick={runDraft}
                disabled={isPending || report?.status !== "completed"}
                className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:opacity-90 disabled:opacity-40"
              >
                {isPending ? "Drafting…" : "Generate draft"}
              </button>
            )}
          </section>

          {actionError && <p className="text-sm text-danger">{actionError}</p>}

          <button
            onClick={handleSkip}
            disabled={isPending}
            className="self-start text-sm text-ink-muted hover:text-ink"
          >
            Skip this submission
          </button>
        </div>
      </div>

      {zoomedUrl && <ZoomOverlay url={zoomedUrl} onClose={() => setZoomedUrl(null)} />}
    </div>
  );
}

/**
 * Full-screen zoom for a tapped card photo. Focuses itself on mount so
 * Escape works immediately, and only the backdrop (not the image itself)
 * closes it on click — tapping the photo to look closer shouldn't also
 * dismiss it.
 */
function ZoomOverlay({ url, onClose }: { url: string; onClose: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    containerRef.current?.focus();
  }, []);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Zoomed card photo"
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 focus:outline-none"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt="Zoomed card photo"
        className="max-h-full max-w-full rounded-lg object-contain"
        onClick={(e) => e.stopPropagation()}
      />
      <button
        type="button"
        onClick={onClose}
        aria-label="Close zoomed image"
        className="absolute right-4 top-4 rounded-full bg-black/70 px-3 py-1.5 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
      >
        Close
      </button>
    </div>
  );
}

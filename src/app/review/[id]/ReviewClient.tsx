"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GradeBadge } from "@/components/GradeBadge";
import { DraftEditor } from "@/components/DraftEditor";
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
}

const POLL_INTERVAL_MS = 5000;

export function ReviewClient({
  submission,
  analysis,
  report,
  draft,
  images,
}: ReviewClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const [permalink, setPermalink] = useState("");

  const isProcessing = Boolean(analysis) && report?.status === "processing";

  // Grading runs in the background for 30-120s — poll by re-fetching the
  // server component until the report finishes, rather than blocking on
  // it anywhere in a request handler.
  useEffect(() => {
    if (!isProcessing) return;
    const interval = setInterval(() => router.refresh(), POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [isProcessing, router]);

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
        setActionError(body.error ?? "Analysis failed.");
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
        setActionError(body.error ?? "Draft generation failed.");
        return;
      }
      router.refresh();
    });
  };

  const handleMarkPosted = () => {
    if (!draft) return;
    startTransition(async () => {
      await markPosted(
        submission.id,
        draft.id,
        draft.edited_body ?? draft.body,
        permalink || null
      );
      router.refresh();
    });
  };

  const handleSkip = () => {
    startTransition(async () => {
      await skipSubmission(submission.id);
      router.push("/queue");
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <a
          href={submission.reddit_url}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-blue-600 hover:underline"
        >
          {submission.reddit_url}
        </a>
        <h1 className="text-xl font-semibold">
          {submission.title || "Untitled submission"}
        </h1>
        {submission.author && (
          <p className="text-sm text-neutral-500">by u/{submission.author}</p>
        )}
        {(submission.card_name || submission.set_name) && (
          <p className="text-sm text-neutral-500">
            {[submission.card_name, submission.set_name].filter(Boolean).join(" · ")}
          </p>
        )}
        {submission.note && (
          <p className="rounded-md bg-neutral-100 p-3 text-sm text-neutral-700">
            {submission.note}
          </p>
        )}
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {images.map(({ path, url }, i) => {
              const isFront = path === submission.front_path;
              const isBack = path === submission.back_path;
              const label = isFront ? "Front" : isBack ? "Back" : `Image ${i + 1}`;
              return (
                <div key={path} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={label}
                    className={`h-24 w-24 rounded-md border object-cover ${
                      isFront || isBack ? "border-neutral-900" : "border-neutral-200"
                    }`}
                  />
                  {(isFront || isBack) && (
                    <span className="absolute left-1 top-1 rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
                      {label}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <section className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-neutral-500">Analysis</h2>

        {!analysis && (
          <>
            <GradeBadge predictedGrade={null} subgrades={null} />
            <button
              onClick={runAnalyze}
              disabled={isPending || !submission.front_path || !submission.back_path}
              className="self-start rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
            >
              {isPending ? "Starting…" : "Run grading model"}
            </button>
            {(!submission.front_path || !submission.back_path) && (
              <p className="text-xs text-neutral-400">
                No front/back image chosen for this submission yet.
              </p>
            )}
          </>
        )}

        {analysis && isProcessing && (
          <p className="text-sm text-neutral-500">
            Analyzing… this usually takes 30–120 seconds. This page checks
            back automatically.
          </p>
        )}

        {analysis && report?.status === "failed" && (
          <p className="text-sm text-rose-600">
            Grading failed: {report.recommendation_reason || "no reason given."}
          </p>
        )}

        {analysis && report?.status === "completed" && (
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
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-neutral-500">Draft reply</h2>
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
            <div className="flex items-end gap-2 border-t border-neutral-100 pt-3">
              <label className="flex flex-1 flex-col gap-1 text-xs text-neutral-500">
                Permalink (after you post it yourself)
                <input
                  type="url"
                  value={permalink}
                  onChange={(e) => setPermalink(e.target.value)}
                  placeholder="https://reddit.com/r/PokeGrading/comments/.../"
                  className="rounded-md border border-neutral-300 px-2 py-1 text-sm"
                />
              </label>
              <button
                onClick={handleMarkPosted}
                disabled={isPending || submission.status === "posted"}
                className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50"
              >
                {submission.status === "posted" ? "Marked posted" : "Mark posted"}
              </button>
            </div>
          </>
        ) : (
          <button
            onClick={runDraft}
            disabled={isPending || report?.status !== "completed"}
            className="self-start rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {isPending ? "Drafting…" : "Generate draft"}
          </button>
        )}
      </section>

      {actionError && <p className="text-sm text-rose-600">{actionError}</p>}

      <button
        onClick={handleSkip}
        disabled={isPending}
        className="self-start text-sm text-neutral-400 hover:text-neutral-600"
      >
        Skip this submission
      </button>
    </div>
  );
}

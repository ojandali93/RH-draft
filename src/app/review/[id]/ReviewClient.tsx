"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GradeBadge } from "@/components/GradeBadge";
import { DraftEditor } from "@/components/DraftEditor";
import type { CardAnalysis, Draft, Submission } from "@/types";
import { markDraftCopied, markPosted, saveEditedDraft, skipSubmission } from "./actions";

interface ReviewClientProps {
  submission: Submission;
  analysis: CardAnalysis | null;
  draft: Draft | null;
}

export function ReviewClient({ submission, analysis, draft }: ReviewClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const [permalink, setPermalink] = useState("");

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
        {submission.note && (
          <p className="rounded-md bg-neutral-100 p-3 text-sm text-neutral-700">
            {submission.note}
          </p>
        )}
      </div>

      <section className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-neutral-500">Analysis</h2>
        <GradeBadge
          predictedGrade={analysis?.predicted_grade ?? null}
          subgrades={analysis?.subgrades ?? null}
          confidence={analysis?.confidence ?? null}
        />
        {!analysis && (
          <button
            onClick={runAnalyze}
            disabled={isPending || submission.image_paths.length === 0}
            className="self-start rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {isPending ? "Analyzing…" : "Run grading model"}
          </button>
        )}
        {submission.image_paths.length === 0 && !analysis && (
          <p className="text-xs text-neutral-400">
            No images on this submission yet.
          </p>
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
            disabled={isPending || !analysis}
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

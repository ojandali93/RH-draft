import { notFound } from "next/navigation";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getReport, type GradingReport } from "@/lib/grading/client";
import { ReviewClient } from "./ReviewClient";

export const dynamic = "force-dynamic";

const SIGNED_URL_TTL_SECONDS = 300;

/**
 * `POST /grading/ai-analyze` on the ReverseHolo backend replies
 * immediately and runs the model in a background job (setImmediate) on
 * that instance. If that instance restarts mid-analysis, nothing ever
 * writes a final status — the row sits at "processing" forever with
 * nothing downstream to catch it. Rather than let the review screen poll
 * indefinitely, anything still "processing" past this point is treated
 * as stranded: shown as failed, with a Retry that starts a fresh
 * analysis. The original row is never deleted — it's just superseded.
 */
const STRANDED_AFTER_MS = 5 * 60 * 1000;

export default async function ReviewPage({
  params,
}: PageProps<"/review/[id]">) {
  const { id } = await params;
  const supabase = createServiceRoleClient();

  const { data: submission } = await supabase
    .from("dq_submissions")
    .select("*")
    .eq("id", id)
    .single();

  if (!submission) {
    notFound();
  }

  const { data: analysis } = await supabase
    .from("dq_analyses")
    .select("*")
    .eq("submission_id", id)
    .order("requested_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // dq_analyses only stores a pointer (report_id) — the actual
  // prediction lives on ai_grading_reports in the product schema. Read
  // it live rather than caching it locally.
  let report: GradingReport | null = null;
  if (analysis) {
    report = await getReport(analysis.report_id);

    // Self-heal: keep dq_analyses.status in sync with the report it
    // points to, so the queue/status badges don't go stale.
    if (report && report.status !== analysis.status) {
      const patch: Record<string, unknown> = { status: report.status };
      if (report.status === "completed" || report.status === "failed") {
        patch.completed_at = new Date().toISOString();
      }
      await supabase.from("dq_analyses").update(patch).eq("id", analysis.id);
      analysis.status = report.status;
    }
  }

  // Neither the report nor the local pointer will ever self-heal out of
  // "processing" if the backend instance that was running the job died —
  // there's nothing left to write the terminal status. Age it out instead
  // of polling forever.
  const isStranded =
    Boolean(analysis) &&
    analysis!.status === "processing" &&
    Date.now() - new Date(analysis!.requested_at).getTime() > STRANDED_AFTER_MS;

  const { data: draft } = analysis
    ? await supabase
        .from("dq_drafts")
        .select("*")
        .eq("analysis_id", analysis.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
    : { data: null };

  // Private bucket — short-lived signed URLs only, never getPublicUrl.
  // These images are other people's card photos from Reddit posts. Paths
  // are kept alongside the URLs so ReviewClient can label Front/Back by
  // matching against front_path/back_path — not by array position.
  const imagePaths: string[] = submission.image_paths ?? [];
  const imageEntries = (
    await Promise.all(
      imagePaths.map(async (path) => {
        const { data, error } = await supabase.storage
          .from("dq-cards")
          .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
        if (error || !data) return null;
        return { path, url: data.signedUrl };
      })
    )
  ).filter((entry): entry is { path: string; url: string } => Boolean(entry));

  return (
    <ReviewClient
      submission={submission}
      analysis={analysis}
      report={report}
      draft={draft}
      images={imageEntries}
      isStranded={isStranded}
    />
  );
}

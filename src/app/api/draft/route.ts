import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getReport, toDraftFacts } from "@/lib/grading/client";
import { generateDraft } from "@/lib/drafting/generate";

/**
 * POST /api/draft
 * Body: { analysisId: string }
 *
 * Turns a completed grading report into suggested reply text via Claude,
 * and stores it in dq_drafts. dq_analyses only holds a pointer
 * (report_id) — the actual predictions are read live from
 * ai_grading_reports via getReport(), never copied into a local table.
 *
 * This route only ever writes to this app's own dq_* tables. The
 * resulting text is returned for the founder to read, edit, and copy by
 * hand on /review/[id]. Nothing here calls Reddit in any way.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const analysisId = body?.analysisId;

  if (typeof analysisId !== "string") {
    return NextResponse.json(
      { error: "analysisId is required." },
      { status: 400 }
    );
  }

  const supabase = createServiceRoleClient();

  const { data: analysis, error: analysisError } = await supabase
    .from("dq_analyses")
    .select("*, dq_submissions(title, note)")
    .eq("id", analysisId)
    .single();

  if (analysisError || !analysis) {
    return NextResponse.json({ error: "Analysis not found." }, { status: 404 });
  }

  const report = await getReport(analysis.report_id);

  if (!report) {
    return NextResponse.json({ error: "Report not found." }, { status: 404 });
  }
  if (report.status !== "completed") {
    return NextResponse.json(
      { error: `Report is not ready yet (status: ${report.status}).` },
      { status: 409 }
    );
  }

  const submission = analysis.dq_submissions as unknown as {
    title: string | null;
    note: string | null;
  } | null;

  let draftText: string;
  try {
    draftText = await generateDraft({
      facts: toDraftFacts(report),
      postTitle: submission?.title ?? null,
      note: submission?.note ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Draft generation failed.",
      },
      { status: 502 }
    );
  }

  const mentionsProduct = /reverseholo/i.test(draftText);

  const { data: draft, error: insertError } = await supabase
    .from("dq_drafts")
    .insert({
      submission_id: analysis.submission_id,
      analysis_id: analysis.id,
      body: draftText,
      mentions_product: mentionsProduct,
    })
    .select()
    .single();

  if (insertError || !draft) {
    return NextResponse.json(
      { error: insertError?.message ?? "Failed to store draft." },
      { status: 500 }
    );
  }

  await supabase
    .from("dq_submissions")
    .update({ status: "drafted" })
    .eq("id", analysis.submission_id);

  return NextResponse.json({ draft });
}

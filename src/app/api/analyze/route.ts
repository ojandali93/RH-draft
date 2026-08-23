import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { gradeCard } from "@/lib/grading/client";

/**
 * POST /api/analyze
 * Body: { submissionId: string }
 *
 * Runs the founder's grading model against a submission's images and
 * stores the result in card_analyses. This route has no Reddit
 * involvement at all — it only reads images already stored in Supabase
 * from /submit.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const submissionId = body?.submissionId;

  if (typeof submissionId !== "string") {
    return NextResponse.json(
      { error: "submissionId is required." },
      { status: 400 }
    );
  }

  const supabase = createServiceRoleClient();

  const { data: submission, error: submissionError } = await supabase
    .from("submissions")
    .select("*")
    .eq("id", submissionId)
    .single();

  if (submissionError || !submission) {
    return NextResponse.json(
      { error: "Submission not found." },
      { status: 404 }
    );
  }

  const imagePaths: string[] = submission.image_paths ?? [];
  if (imagePaths.length === 0) {
    return NextResponse.json(
      { error: "Submission has no images to analyze." },
      { status: 400 }
    );
  }

  let result;
  try {
    result = await gradeCard({ imagePaths, note: submission.note ?? undefined });
  } catch (err) {
    // gradeCard() is a stub until GRADING_API_URL's contract is final —
    // see the TODO in src/lib/grading/client.ts. Surface a clear 501
    // rather than pretending analysis succeeded.
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Grading model call failed.",
      },
      { status: 501 }
    );
  }

  const { data: analysis, error: insertError } = await supabase
    .from("card_analyses")
    .insert({
      submission_id: submissionId,
      model_version: result.model_version,
      predicted_grade: result.predicted_grade,
      subgrades: result.subgrades,
      confidence: result.confidence,
      raw_response: result.raw,
    })
    .select()
    .single();

  if (insertError || !analysis) {
    return NextResponse.json(
      { error: insertError?.message ?? "Failed to store analysis." },
      { status: 500 }
    );
  }

  await supabase
    .from("submissions")
    .update({ status: "analyzed" })
    .eq("id", submissionId);

  return NextResponse.json({ analysis });
}

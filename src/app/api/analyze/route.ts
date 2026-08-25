import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { startAnalysis } from "@/lib/grading/client";
import { apiError, apiErrorFromCaught } from "@/lib/apiError";

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function extOf(path: string): string {
  return path.split(".").pop()?.toLowerCase() ?? "jpg";
}

async function downloadAsBase64(
  supabase: ReturnType<typeof createServiceRoleClient>,
  path: string
): Promise<{ base64: string; mime: string }> {
  const { data, error } = await supabase.storage.from("dq-cards").download(path);
  if (error || !data) {
    throw new Error(`Failed to download ${path}: ${error?.message ?? "no data"}`);
  }
  const buffer = Buffer.from(await data.arrayBuffer());
  const mime = data.type || MIME_BY_EXT[extOf(path)] || "image/jpeg";
  return { base64: buffer.toString("base64"), mime };
}

/**
 * POST /api/analyze
 * Body: { submissionId: string }
 *
 * Kicks off grading via the ReverseHolo backend's async analyze endpoint
 * and returns immediately with a dq_analyses row pointing at the report.
 *
 * `POST /grading/ai-analyze` runs Gemini in the background for
 * 30-120 seconds — this handler does NOT wait for it to finish (that
 * would time out a serverless function). The review page polls
 * getReport(report_id) until status flips to "completed" or "failed".
 *
 * This route has no Reddit involvement at all — it only reads images
 * already stored in the private dq-cards bucket from /submit.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const submissionId = body?.submissionId;

  if (typeof submissionId !== "string") {
    return apiError(400, "submissionId is required.", { context: "POST /api/analyze" });
  }

  const supabase = createServiceRoleClient();

  const { data: submission, error: submissionError } = await supabase
    .from("dq_submissions")
    .select("*")
    .eq("id", submissionId)
    .single();

  if (submissionError || !submission) {
    return apiError(404, "Submission not found.", {
      context: `POST /api/analyze submission=${submissionId}`,
      cause: submissionError,
    });
  }

  const frontPath: string | null = submission.front_path;
  const backPath: string | null = submission.back_path;
  if (!frontPath || !backPath) {
    return apiError(
      400,
      "This submission is missing a front and/or back image — choose both on /submit or /review before grading.",
      { context: `POST /api/analyze submission=${submissionId}` }
    );
  }

  let front, back;
  try {
    [front, back] = await Promise.all([
      downloadAsBase64(supabase, frontPath),
      downloadAsBase64(supabase, backPath),
    ]);
  } catch (err) {
    return apiError(500, err instanceof Error ? err.message : "Failed to read images.", {
      context: `POST /api/analyze submission=${submissionId} (download)`,
      cause: err,
    });
  }

  let reportId: string;
  try {
    reportId = await startAnalysis({
      frontBase64: front.base64,
      frontMime: front.mime,
      backBase64: back.base64,
      backMime: back.mime,
      cardName: submission.card_name ?? undefined,
      setName: submission.set_name ?? undefined,
    });
  } catch (err) {
    return apiErrorFromCaught(err, `POST /api/analyze submission=${submissionId} (startAnalysis)`);
  }

  const { data: analysis, error: insertError } = await supabase
    .from("dq_analyses")
    .insert({
      submission_id: submissionId,
      report_id: reportId,
      status: "processing",
    })
    .select()
    .single();

  if (insertError || !analysis) {
    return apiError(500, insertError?.message ?? "Failed to store analysis.", {
      context: `POST /api/analyze submission=${submissionId} (insert dq_analyses, report=${reportId})`,
      cause: insertError,
    });
  }

  await supabase
    .from("dq_submissions")
    .update({ status: "analyzing" })
    .eq("id", submissionId);

  return NextResponse.json({ analysis });
}

import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { generateDraft } from "@/lib/drafting/generate";

/**
 * POST /api/draft
 * Body: { analysisId: string }
 *
 * Turns a card_analyses row into suggested reply text via Claude, and
 * stores it in `drafts`. This route only ever writes to this app's own
 * Supabase tables — the resulting text is returned for the founder to
 * read, edit, and post by hand on /review/[id]. Nothing here calls
 * Reddit in any way.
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
    .from("card_analyses")
    .select("*, submissions(title, note)")
    .eq("id", analysisId)
    .single();

  if (analysisError || !analysis) {
    return NextResponse.json({ error: "Analysis not found." }, { status: 404 });
  }

  const submission = analysis.submissions as unknown as {
    title: string | null;
    note: string | null;
  } | null;

  let draftText: string;
  try {
    draftText = await generateDraft({
      analysis: {
        model_version: analysis.model_version,
        predicted_grade: analysis.predicted_grade,
        subgrades: analysis.subgrades,
        confidence: analysis.confidence,
      },
      postTitle: submission?.title ?? null,
      note: submission?.note ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Draft generation failed.",
      },
      { status: 502 }
    );
  }

  const mentionsProduct = /reverseholo/i.test(draftText);

  const { data: draft, error: insertError } = await supabase
    .from("drafts")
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
    .from("submissions")
    .update({ status: "drafted" })
    .eq("id", analysis.submission_id);

  return NextResponse.json({ draft });
}

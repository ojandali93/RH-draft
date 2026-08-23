"use server";

import { revalidatePath } from "next/cache";
import { createServiceRoleClient } from "@/lib/supabase/server";
import type { DraftStatus } from "@/types";

/**
 * Persists the founder's hand-edited draft text. Editing happens here so
 * he can revise before copying — this never touches Reddit.
 */
export async function saveEditedDraft(draftId: string, editedBody: string) {
  const supabase = createServiceRoleClient();
  const { error } = await supabase
    .from("dq_drafts")
    .update({ edited_body: editedBody })
    .eq("id", draftId);

  if (error) throw new Error(error.message);
}

/**
 * Records that the founder clicked Copy in DraftEditor. Purely a status
 * update in our own database — this is not a Reddit call and does not
 * trigger one.
 */
export async function markDraftCopied(draftId: string) {
  const supabase = createServiceRoleClient();
  const { error } = await supabase
    .from("dq_drafts")
    .update({ status: "copied" satisfies DraftStatus })
    .eq("id", draftId);

  if (error) throw new Error(error.message);
}

/**
 * Logs that the founder posted the comment himself, by hand, in
 * Reddit's own interface. `permalink` is whatever he pastes back in
 * after posting — this app never has a permalink of its own to give,
 * since it never posts anything.
 */
export async function markPosted(
  submissionId: string,
  draftId: string,
  finalBody: string,
  permalink: string | null
) {
  const supabase = createServiceRoleClient();

  const { error: insertError } = await supabase.from("dq_posted_comments").insert({
    submission_id: submissionId,
    draft_id: draftId,
    body_final: finalBody,
    permalink,
  });
  if (insertError) throw new Error(insertError.message);

  await supabase.from("dq_drafts").update({ status: "posted" }).eq("id", draftId);
  await supabase
    .from("dq_submissions")
    .update({ status: "posted" })
    .eq("id", submissionId);

  revalidatePath(`/review/${submissionId}`);
  revalidatePath("/queue");
}

export async function skipSubmission(submissionId: string, reason?: string) {
  const supabase = createServiceRoleClient();
  await supabase
    .from("dq_submissions")
    .update({ status: "skipped", skip_reason: reason ?? null })
    .eq("id", submissionId);

  revalidatePath("/queue");
}

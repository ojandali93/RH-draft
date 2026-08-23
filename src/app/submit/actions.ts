"use server";

import { redirect } from "next/navigation";
import { createServiceRoleClient } from "@/lib/supabase/server";

/**
 * Creates a submission from what the founder pasted/dropped on /submit,
 * uploading any images to the private `dq-cards` storage bucket. This is
 * the only way rows land in dq_submissions — there is no crawler, no
 * scheduled job, nothing reading Reddit on its own. The founder found
 * the post himself and is telling the tool about it by hand.
 *
 * The first two images become the front and back sent to the grading
 * model in /api/analyze — see the note on /submit's form.
 */
export async function createSubmission(formData: FormData) {
  const redditUrl = formData.get("reddit_url")?.toString().trim();
  const title = formData.get("title")?.toString().trim() || null;
  const author = formData.get("author")?.toString().trim() || null;
  const note = formData.get("note")?.toString().trim() || null;
  const cardName = formData.get("card_name")?.toString().trim() || null;
  const setName = formData.get("set_name")?.toString().trim() || null;
  const files = formData
    .getAll("images")
    .filter((f): f is File => f instanceof File && f.size > 0);

  if (!redditUrl) {
    throw new Error("Reddit URL is required.");
  }

  const supabase = createServiceRoleClient();

  const { data: submission, error } = await supabase
    .from("dq_submissions")
    .insert({
      reddit_url: redditUrl,
      title,
      author,
      note,
      card_name: cardName,
      set_name: setName,
    })
    .select()
    .single();

  if (error || !submission) {
    // dq_submissions has a unique constraint on reddit_url.
    if (error?.code === "23505") {
      throw new Error("This post has already been submitted.");
    }
    throw new Error(error?.message ?? "Failed to create submission.");
  }

  const imagePaths: string[] = [];
  for (const [index, file] of files.entries()) {
    const ext = file.name.split(".").pop() || "jpg";
    const path = `${submission.id}/${index}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from("dq-cards")
      .upload(path, file, { contentType: file.type || "image/jpeg" });

    if (uploadError) {
      // Don't fail the whole submission over one bad image upload — the
      // founder can re-add images from /review.
      console.error("[submit] image upload failed:", uploadError.message);
      continue;
    }
    imagePaths.push(path);
  }

  if (imagePaths.length > 0) {
    await supabase
      .from("dq_submissions")
      .update({ image_paths: imagePaths })
      .eq("id", submission.id);
  }

  redirect(`/review/${submission.id}`);
}

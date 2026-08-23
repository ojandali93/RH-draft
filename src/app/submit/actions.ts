"use server";

import { redirect } from "next/navigation";
import { createServiceRoleClient } from "@/lib/supabase/server";

/**
 * Creates the minimal dq_submissions row the moment the FIRST image
 * finishes uploading to Storage — not when the form is finally saved.
 *
 * Images now land in the private dq-cards bucket straight from the
 * browser (see ImageDropzone / /api/upload-url), which happens before
 * any row exists. If the founder abandons the page mid-upload, those
 * objects would otherwise be orphaned with nothing pointing at them. A
 * partial dq_submissions row is easy to spot and delete later; an
 * orphaned Storage object is not.
 *
 * `id` is generated client-side (crypto.randomUUID()) before the first
 * upload even starts, so the Storage path prefix and this row agree.
 * Idempotent — safe if called more than once for the same id.
 */
export async function ensureSubmissionRow(id: string, redditUrl: string) {
  const url = redditUrl.trim();
  if (!url) {
    throw new Error("Enter the Reddit URL before adding images.");
  }

  const supabase = createServiceRoleClient();

  const { error } = await supabase
    .from("dq_submissions")
    .upsert({ id, reddit_url: url, status: "new" }, { onConflict: "id", ignoreDuplicates: true });

  if (error) {
    // dq_submissions has a unique constraint on reddit_url — this only
    // fires for a genuinely different submission already using this URL,
    // since ON CONFLICT (id) DO NOTHING absorbs a repeat call for the
    // same id.
    if (error.code === "23505") {
      throw new Error("This post has already been submitted.");
    }
    throw new Error(error.message);
  }
}

/**
 * Finishes a submission once the founder hits Save. All the image bytes
 * are already in Storage by this point (see ensureSubmissionRow above) —
 * this only ever sends strings, so the request body stays a few hundred
 * bytes regardless of how many photos were uploaded or how large they
 * were before compression.
 */
export async function finalizeSubmission(formData: FormData) {
  const id = formData.get("id")?.toString();
  const redditUrl = formData.get("reddit_url")?.toString().trim();
  const title = formData.get("title")?.toString().trim() || null;
  const author = formData.get("author")?.toString().trim() || null;
  const note = formData.get("note")?.toString().trim() || null;
  const cardName = formData.get("card_name")?.toString().trim() || null;
  const setName = formData.get("set_name")?.toString().trim() || null;
  const frontPath = formData.get("front_path")?.toString() || null;
  const backPath = formData.get("back_path")?.toString() || null;
  const imagePaths = formData.getAll("image_paths").map((v) => v.toString());

  if (!id) {
    throw new Error("Missing submission id.");
  }
  if (!redditUrl) {
    throw new Error("Reddit URL is required.");
  }
  if (!frontPath || !backPath) {
    throw new Error("Choose a front and back image before submitting.");
  }

  const supabase = createServiceRoleClient();

  const { error } = await supabase.from("dq_submissions").upsert(
    {
      id,
      reddit_url: redditUrl,
      title,
      author,
      note,
      card_name: cardName,
      set_name: setName,
      image_paths: imagePaths,
      front_path: frontPath,
      back_path: backPath,
      status: "new",
    },
    { onConflict: "id" }
  );

  if (error) {
    if (error.code === "23505") {
      throw new Error("This post has already been submitted.");
    }
    throw new Error(error.message);
  }

  redirect(`/review/${id}`);
}

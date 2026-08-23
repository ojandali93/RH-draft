/**
 * Shared domain types for reverseholo-draft-queue.
 *
 * These mirror the dq_* tables in supabase/migrations/0001_draft_queue.sql
 * and 0002_front_back_selection.sql — the record of what's actually
 * deployed in the shared ReverseHolo Supabase project. Keep them in sync
 * by hand; there's no generated-types pipeline yet.
 *
 * Grading-result types (GradingReport, GradingPredictions, etc.) live in
 * lib/grading/client.ts, not here — dq_analyses only stores a pointer
 * (report_id) into the product's ai_grading_reports table, it does not
 * duplicate the prediction data locally.
 */

export type SubmissionStatus =
  | "new"
  | "analyzing"
  | "analyzed"
  | "drafted"
  | "posted"
  | "skipped";

export type DraftStatus = "pending" | "copied" | "posted" | "rejected";

export type AnalysisStatus = "processing" | "completed" | "failed";

export interface Submission {
  id: string;
  reddit_url: string;
  title: string | null;
  author: string | null;
  note: string | null;
  /** Passed through to the grading API as cardName. */
  card_name: string | null;
  /** Passed through to the grading API as setName. */
  set_name: string | null;
  /** Every uploaded image's path in the private dq-cards storage bucket. */
  image_paths: string[];
  /**
   * Explicitly chosen — not positional. Both must be set before grading
   * can run; see /submit's front/back picker in ImageDropzone.
   */
  front_path: string | null;
  back_path: string | null;
  status: SubmissionStatus;
  skip_reason: string | null;
  created_at: string;
}

/**
 * A pointer into ai_grading_reports (the product schema), not a copy of
 * the grading result. Fetch the actual predictions with
 * `getReport(report_id)` from lib/grading/client.ts.
 */
export interface CardAnalysis {
  id: string;
  submission_id: string;
  report_id: string;
  status: AnalysisStatus;
  requested_at: string;
  completed_at: string | null;
}

export interface Draft {
  id: string;
  submission_id: string;
  analysis_id: string | null;
  body: string;
  edited_body: string | null;
  mentions_product: boolean;
  status: DraftStatus;
  created_at: string;
}

export interface PostedComment {
  id: string;
  submission_id: string;
  draft_id: string | null;
  body_final: string;
  posted_at: string;
  permalink: string | null;
  visibility_checked_at: string | null;
  still_visible: boolean | null;
}

/**
 * Subgrades as shown in GradeBadge, sourced from a live
 * ai_grading_reports row via getReport(). Nullable because a report can
 * still be "processing" (or "failed") when this is read.
 */
export interface Subgrades {
  centering: number | null;
  corners: number | null;
  edges: number | null;
  surface: number | null;
}

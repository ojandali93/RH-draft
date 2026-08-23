/**
 * Shared domain types for reverseholo-draft-queue.
 *
 * These mirror the tables defined in supabase/migrations/0001_initial.sql.
 * Keep them in sync by hand for now — this project has no generated-types
 * pipeline yet (see README for how to add `supabase gen types` later).
 */

export type SubmissionStatus =
  | "new"
  | "analyzed"
  | "drafted"
  | "posted"
  | "skipped";

export type DraftStatus = "pending" | "copied" | "posted" | "rejected";

export interface Submission {
  id: string;
  reddit_url: string;
  title: string | null;
  author: string | null;
  note: string | null;
  image_paths: string[];
  status: SubmissionStatus;
  created_at: string;
}

export interface Subgrades {
  centering: number;
  corners: number;
  edges: number;
  surface: number;
}

export interface CardAnalysis {
  id: string;
  submission_id: string;
  model_version: string;
  predicted_grade: number;
  subgrades: Subgrades;
  confidence: number;
  raw_response: unknown;
  created_at: string;
}

export interface Draft {
  id: string;
  submission_id: string;
  analysis_id: string;
  body: string;
  edited_body: string | null;
  mentions_product: boolean;
  status: DraftStatus;
  created_at: string;
}

export interface PostedComment {
  id: string;
  submission_id: string;
  draft_id: string;
  body_final: string;
  posted_at: string;
  permalink: string | null;
  still_visible: boolean | null;
}

export interface Outcome {
  id: string;
  submission_id: string;
  reported_grade: number | null;
  grading_company: string | null;
  source_note: string | null;
  found_at: string;
}

/**
 * Response shape from the founder's own grading model, called via
 * lib/grading/client.ts. This is the contract the /api/analyze route
 * expects back — it does not need to match card_analyses row-for-row,
 * since the API route is what maps one to the other.
 */
export interface GradingResult {
  model_version: string;
  predicted_grade: number;
  subgrades: Subgrades;
  confidence: number;
  notes?: string[];
  raw: unknown;
}

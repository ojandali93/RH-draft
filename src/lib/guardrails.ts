import { createServiceRoleClient } from "@/lib/supabase/server";

/**
 * Server-side usage limits for the founder's own posting habits. These do
 * not prevent this app from doing anything — they inform GuardrailBanner
 * and the /review flow of soft limits the founder wants to see before he
 * decides, by hand, whether to post a comment. Nothing here calls Reddit;
 * enforcement is "warn in the UI," not "block an API call."
 */

export const MAX_COMMENTS_PER_DAY = 3;
export const MAX_MENTIONS_IN_LAST_FOUR = 1;
export const AUTHOR_COOLDOWN_DAYS = 14;

export interface GuardrailStatus {
  commentsToday: number;
  commentsPerDayLimit: number;
  commentsRemainingToday: number;
  /** Count (not a ratio) of the last 4 posted comments that mention ReverseHolo. */
  mentionsLastFour: number;
  mentionsLastFourLimit: number;
  mentionsOverLimit: boolean;
}

interface UsageTodayRow {
  comments_today: number;
  mentions_last_four: number;
}

/**
 * Reads today's usage from dq_usage_today(), a Postgres function defined
 * in supabase/migrations/0001_draft_queue.sql. Counting happens in SQL,
 * against dq_posted_comments / dq_drafts directly, rather than in
 * TypeScript, so the limit can't drift from what's actually in the
 * database.
 */
export async function getGuardrailStatus(): Promise<GuardrailStatus> {
  const supabase = createServiceRoleClient();

  const { data, error } = await supabase
    .rpc("dq_usage_today")
    .single<UsageTodayRow>();

  if (error) {
    throw new Error(`Failed to load dq_usage_today(): ${error.message}`);
  }

  const commentsToday = Number(data?.comments_today ?? 0);
  const mentionsLastFour = Number(data?.mentions_last_four ?? 0);

  return {
    commentsToday,
    commentsPerDayLimit: MAX_COMMENTS_PER_DAY,
    commentsRemainingToday: Math.max(0, MAX_COMMENTS_PER_DAY - commentsToday),
    mentionsLastFour,
    mentionsLastFourLimit: MAX_MENTIONS_IN_LAST_FOUR,
    mentionsOverLimit: mentionsLastFour > MAX_MENTIONS_IN_LAST_FOUR,
  };
}

/**
 * Checks whether the founder has replied to this Reddit author within the
 * last AUTHOR_COOLDOWN_DAYS days. `author` is the Reddit username as
 * recorded on the dq_submissions row, not looked up live.
 */
export async function isAuthorInCooldown(author: string): Promise<boolean> {
  if (!author) return false;

  const supabase = createServiceRoleClient();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - AUTHOR_COOLDOWN_DAYS);

  const { data } = await supabase
    .from("dq_posted_comments")
    .select("id, dq_submissions!inner(author)")
    .eq("dq_submissions.author", author)
    .gte("posted_at", cutoff.toISOString())
    .limit(1);

  return (data?.length ?? 0) > 0;
}

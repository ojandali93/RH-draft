import { createServiceRoleClient } from "@/lib/supabase/server";

/**
 * Server-side usage limits for the founder's own posting habits. These do
 * not prevent this app from doing anything — they inform GuardrailBanner
 * and the /review flow of soft limits the founder wants to see before he
 * decides, by hand, whether to post a comment. Nothing here calls Reddit;
 * enforcement is "warn in the UI," not "block an API call."
 */

export const MAX_DRAFTS_COPIED_PER_DAY = 3;
export const MAX_PRODUCT_MENTION_RATIO = 1 / 4;
export const AUTHOR_COOLDOWN_DAYS = 14;

export interface GuardrailStatus {
  draftsCopiedToday: number;
  draftsCopiedLimit: number;
  draftsCopiedRemaining: number;
  productMentionRatio: number;
  productMentionLimit: number;
  productMentionOverLimit: boolean;
}

/**
 * Reads today's activity from `drafts` / `posted_comments` and computes
 * where the founder stands against the limits above. Called from a
 * Server Component to render GuardrailBanner.
 */
export async function getGuardrailStatus(): Promise<GuardrailStatus> {
  const supabase = createServiceRoleClient();

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const { count: draftsCopiedToday } = await supabase
    .from("drafts")
    .select("id", { count: "exact", head: true })
    .eq("status", "copied")
    .gte("created_at", startOfDay.toISOString());

  const { data: recentComments } = await supabase
    .from("posted_comments")
    .select("draft_id, drafts(mentions_product)")
    .order("posted_at", { ascending: false })
    .limit(20);

  const total = recentComments?.length ?? 0;
  const mentioning =
    recentComments?.filter((row) => {
      const draft = row.drafts as unknown as { mentions_product: boolean } | null;
      return draft?.mentions_product === true;
    }).length ?? 0;

  const productMentionRatio = total > 0 ? mentioning / total : 0;

  return {
    draftsCopiedToday: draftsCopiedToday ?? 0,
    draftsCopiedLimit: MAX_DRAFTS_COPIED_PER_DAY,
    draftsCopiedRemaining: Math.max(
      0,
      MAX_DRAFTS_COPIED_PER_DAY - (draftsCopiedToday ?? 0)
    ),
    productMentionRatio,
    productMentionLimit: MAX_PRODUCT_MENTION_RATIO,
    productMentionOverLimit: productMentionRatio > MAX_PRODUCT_MENTION_RATIO,
  };
}

/**
 * Checks whether the founder has replied to this Reddit author within the
 * last AUTHOR_COOLDOWN_DAYS days. `author` is the Reddit username as
 * recorded on the `submissions` row, not looked up live.
 */
export async function isAuthorInCooldown(author: string): Promise<boolean> {
  if (!author) return false;

  const supabase = createServiceRoleClient();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - AUTHOR_COOLDOWN_DAYS);

  const { data } = await supabase
    .from("posted_comments")
    .select("id, submissions!inner(author)")
    .eq("submissions.author", author)
    .gte("posted_at", cutoff.toISOString())
    .limit(1);

  return (data?.length ?? 0) > 0;
}

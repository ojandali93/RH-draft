import Link from "next/link";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getGuardrailStatus } from "@/lib/guardrails";
import { GuardrailBanner } from "@/components/GuardrailBanner";
import { StatusPill, type PillTone } from "@/components/StatusPill";
import { Age } from "@/components/Age";
import type { Submission } from "@/types";

export const dynamic = "force-dynamic";

const THUMB_TTL_SECONDS = 300;

const STATUS_TONE: Record<Submission["status"], PillTone> = {
  new: "neutral",
  analyzing: "info",
  analyzed: "info",
  drafted: "info",
  posted: "success",
  skipped: "neutral",
};

const STATUS_LABEL: Record<Submission["status"], string> = {
  new: "New",
  analyzing: "Analyzing",
  analyzed: "Analyzed",
  drafted: "Drafted",
  posted: "Posted",
  skipped: "Skipped",
};

/**
 * "Active" (the default) is the actual queue — everything still waiting
 * on a decision. The other tabs are history: submissions that already
 * reached a terminal state, kept visible rather than dropping out of
 * sight the moment they're posted or skipped.
 */
type ViewFilter = "active" | "posted" | "skipped" | "all";

const VIEWS: Array<{ key: ViewFilter; label: string }> = [
  { key: "active", label: "Active" },
  { key: "posted", label: "Posted" },
  { key: "skipped", label: "Skipped" },
  { key: "all", label: "All" },
];

const EMPTY_STATE: Record<ViewFilter, string> = {
  active: "Nothing waiting on you.",
  posted: "Nothing posted yet.",
  skipped: "Nothing skipped.",
  all: "No submissions yet.",
};

function parseView(raw: string | string[] | undefined): ViewFilter {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "posted" || value === "skipped" || value === "all" ? value : "active";
}

interface QueueItem {
  submission: Submission;
  thumbUrl: string | null;
}

async function getCounts(): Promise<Record<ViewFilter, number>> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.from("dq_submissions").select("status");

  if (error) {
    console.error("[queue] failed to load status counts:", error.message);
    return { active: 0, posted: 0, skipped: 0, all: 0 };
  }

  const rows = data ?? [];
  const posted = rows.filter((r) => r.status === "posted").length;
  const skipped = rows.filter((r) => r.status === "skipped").length;
  return { active: rows.length - posted - skipped, posted, skipped, all: rows.length };
}

async function getQueue(view: ViewFilter): Promise<QueueItem[]> {
  const supabase = createServiceRoleClient();
  let query = supabase.from("dq_submissions").select("*").order("created_at", { ascending: false });

  if (view === "active") {
    query = query.neq("status", "posted").neq("status", "skipped");
  } else if (view === "posted" || view === "skipped") {
    query = query.eq("status", view);
  }
  // "all" — no filter.

  const { data, error } = await query;

  if (error) {
    // Table probably doesn't exist yet if the migration hasn't been run
    // against this Supabase project — render an empty queue rather than
    // crashing the page.
    console.error("[queue] failed to load dq_submissions:", error.message);
    return [];
  }

  const submissions: Submission[] = data ?? [];

  // dq-cards is private — thumbnails need a short-lived signed URL each,
  // never getPublicUrl. Front image if chosen, else the first upload.
  return Promise.all(
    submissions.map(async (submission) => {
      const path = submission.front_path ?? submission.image_paths?.[0] ?? null;
      if (!path) return { submission, thumbUrl: null };
      const { data: signed, error: signError } = await supabase.storage
        .from("dq-cards")
        .createSignedUrl(path, THUMB_TTL_SECONDS);
      if (signError || !signed) return { submission, thumbUrl: null };
      return { submission, thumbUrl: signed.signedUrl };
    })
  );
}

export default async function QueuePage({ searchParams }: PageProps<"/queue">) {
  const params = await searchParams;
  const view = parseView(params.view);

  const [queue, counts, guardrails] = await Promise.all([
    getQueue(view),
    getCounts(),
    view === "active" ? getGuardrailStatus().catch(() => null) : Promise.resolve(null),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Queue</h1>
        <Link
          href="/submit"
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-ink transition-opacity hover:opacity-90"
        >
          + New submission
        </Link>
      </div>

      <div role="tablist" aria-label="Filter submissions" className="flex gap-1 border-b border-line">
        {VIEWS.map(({ key, label }) => {
          const isActive = key === view;
          return (
            <Link
              key={key}
              href={key === "active" ? "/queue" : `/queue?view=${key}`}
              role="tab"
              aria-selected={isActive}
              className={`tnum -mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "border-accent text-ink"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              {label}
              <span className="text-xs text-ink-muted">{counts[key]}</span>
            </Link>
          );
        })}
      </div>

      {guardrails && <GuardrailBanner status={guardrails} />}

      {queue.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line p-10 text-center">
          <p className="text-sm text-ink-muted">{EMPTY_STATE[view]}</p>
          <Link
            href="/submit"
            className="rounded-md border border-line px-4 py-2 text-sm font-medium hover:bg-surface-sunk"
          >
            Paste a Reddit link to get started
          </Link>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {queue.map(({ submission, thumbUrl }) => (
            <li key={submission.id}>
              <Link
                href={`/review/${submission.id}`}
                className="group flex flex-col gap-2 rounded-lg border border-line bg-surface p-2 transition-colors hover:border-accent"
              >
                <div className="relative aspect-square overflow-hidden rounded-md bg-surface-sunk">
                  {thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl}
                      alt={submission.title ? `Card photo for "${submission.title}"` : "Submitted card photo"}
                      className={`h-full w-full object-cover ${
                        submission.status === "skipped" ? "opacity-50" : ""
                      }`}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-ink-muted">
                      No image
                    </div>
                  )}
                  <div className="absolute right-1.5 top-1.5">
                    <StatusPill label={STATUS_LABEL[submission.status]} tone={STATUS_TONE[submission.status]} />
                  </div>
                </div>
                <div className="flex flex-col gap-0.5 px-0.5">
                  <span className="truncate text-sm font-medium text-ink" title={submission.title ?? submission.reddit_url}>
                    {submission.title || submission.reddit_url}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-ink-muted">
                    {submission.author && <span className="truncate">u/{submission.author}</span>}
                    {submission.author && <span aria-hidden="true">·</span>}
                    <Age since={submission.created_at} />
                    <span>ago</span>
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

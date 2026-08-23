import Link from "next/link";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getGuardrailStatus } from "@/lib/guardrails";
import { GuardrailBanner } from "@/components/GuardrailBanner";
import type { Submission } from "@/types";

export const dynamic = "force-dynamic";

const STATUS_STYLES: Record<Submission["status"], string> = {
  new: "bg-neutral-100 text-neutral-700",
  analyzing: "bg-blue-100 text-blue-700",
  analyzed: "bg-blue-100 text-blue-700",
  drafted: "bg-purple-100 text-purple-700",
  posted: "bg-emerald-100 text-emerald-700",
  skipped: "bg-neutral-100 text-neutral-400",
};

async function getQueue(): Promise<Submission[]> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("dq_submissions")
    .select("*")
    .neq("status", "posted")
    .neq("status", "skipped")
    .order("created_at", { ascending: false });

  if (error) {
    // Table probably doesn't exist yet if the migration hasn't been run
    // against this Supabase project — render an empty queue rather than
    // crashing the page.
    console.error("[queue] failed to load dq_submissions:", error.message);
    return [];
  }

  return data ?? [];
}

export default async function QueuePage() {
  const [submissions, guardrails] = await Promise.all([
    getQueue(),
    getGuardrailStatus().catch(() => null),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Queue</h1>
        <Link
          href="/submit"
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700"
        >
          + New submission
        </Link>
      </div>

      {guardrails && <GuardrailBanner status={guardrails} />}

      {submissions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">
          Nothing waiting on you. Paste a Reddit link on{" "}
          <Link href="/submit" className="underline">
            Submit
          </Link>{" "}
          to get started.
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {submissions.map((submission) => (
            <li key={submission.id}>
              <Link
                href={`/review/${submission.id}`}
                className="flex items-center justify-between rounded-lg border border-neutral-200 bg-white px-4 py-3 hover:border-neutral-400"
              >
                <div className="flex flex-col">
                  <span className="font-medium">
                    {submission.title || submission.reddit_url}
                  </span>
                  <span className="text-xs text-neutral-500">
                    {submission.author ? `u/${submission.author} · ` : ""}
                    {new Date(submission.created_at).toLocaleString()}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                    STATUS_STYLES[submission.status]
                  }`}
                >
                  {submission.status}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

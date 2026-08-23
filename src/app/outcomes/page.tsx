import Link from "next/link";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface DuePost {
  submissionId: string;
  title: string | null;
  redditUrl: string;
  permalink: string | null;
  postedAt: string;
}

async function getDueOutcomes(): Promise<DuePost[]> {
  const supabase = createServiceRoleClient();

  const { data: posted, error: postedError } = await supabase
    .from("posted_comments")
    .select("submission_id, permalink, posted_at, submissions(title, reddit_url)")
    .order("posted_at", { ascending: true });

  if (postedError) {
    console.error("[outcomes] failed to load posted_comments:", postedError.message);
    return [];
  }

  const { data: outcomes, error: outcomesError } = await supabase
    .from("outcomes")
    .select("submission_id");

  if (outcomesError) {
    console.error("[outcomes] failed to load outcomes:", outcomesError.message);
    return [];
  }

  const alreadyChecked = new Set((outcomes ?? []).map((o) => o.submission_id));

  return (posted ?? [])
    .filter((row) => !alreadyChecked.has(row.submission_id))
    .map((row) => {
      const submission = row.submissions as unknown as {
        title: string | null;
        reddit_url: string;
      } | null;
      return {
        submissionId: row.submission_id,
        title: submission?.title ?? null,
        redditUrl: submission?.reddit_url ?? "",
        permalink: row.permalink,
        postedAt: row.posted_at,
      };
    });
}

export default async function OutcomesPage() {
  const due = await getDueOutcomes();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">Outcomes</h1>
        <p className="text-sm text-neutral-500">
          Posts you&rsquo;ve replied to that don&rsquo;t have a ground-truth grade
          logged yet — useful for checking the model later, once a card
          actually comes back graded.
        </p>
      </div>

      {due.length === 0 ? (
        <div className="rounded-lg border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">
          Nothing due for a follow-up check right now.
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {due.map((item) => (
            <li
              key={item.submissionId}
              className="flex items-center justify-between rounded-lg border border-neutral-200 bg-white px-4 py-3"
            >
              <div className="flex flex-col">
                <span className="font-medium">
                  {item.title || item.redditUrl}
                </span>
                <span className="text-xs text-neutral-500">
                  Posted {new Date(item.postedAt).toLocaleDateString()}
                  {item.permalink && (
                    <>
                      {" · "}
                      <a
                        href={item.permalink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 hover:underline"
                      >
                        view thread
                      </a>
                    </>
                  )}
                </span>
              </div>
              <Link
                href={`/review/${item.submissionId}`}
                className="text-sm text-neutral-600 hover:underline"
              >
                Open
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

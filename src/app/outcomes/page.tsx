import { createServiceRoleClient } from "@/lib/supabase/server";
import { getReport, type GradingReport } from "@/lib/grading/client";
import { recordOutcome } from "./actions";

export const dynamic = "force-dynamic";

const GRADING_COMPANIES = ["PSA", "BGS", "CGC", "SGC", "TAG"] as const;

/**
 * ai_grading_reports also carries actual_grade / actual_company /
 * actual_cert / actual_recorded_at (written by recordActualGrade()), but
 * GradingReport in lib/grading/client.ts doesn't model them — nothing
 * else reads them back. Widened locally rather than editing that file.
 */
type ReportWithActual = GradingReport & { actual_recorded_at: string | null };

interface DuePost {
  submissionId: string;
  reportId: string;
  title: string | null;
  redditUrl: string;
  permalink: string | null;
  postedAt: string;
}

async function getDueOutcomes(): Promise<DuePost[]> {
  const supabase = createServiceRoleClient();

  const { data: posted, error } = await supabase
    .from("dq_posted_comments")
    .select(
      "submission_id, permalink, posted_at, dq_submissions(title, reddit_url), dq_drafts(analysis_id, dq_analyses(report_id))"
    )
    .order("posted_at", { ascending: true });

  if (error) {
    console.error("[outcomes] failed to load dq_posted_comments:", error.message);
    return [];
  }

  const due: DuePost[] = [];

  for (const row of posted ?? []) {
    const submission = row.dq_submissions as unknown as {
      title: string | null;
      reddit_url: string;
    } | null;
    const draft = row.dq_drafts as unknown as {
      analysis_id: string | null;
      dq_analyses: { report_id: string } | null;
    } | null;
    const reportId = draft?.dq_analyses?.report_id;

    if (!reportId) continue; // no analysis on record — nothing to check

    const report = (await getReport(reportId)) as ReportWithActual | null;
    if (!report) continue;
    if (report.status !== "completed") continue; // nothing to compare yet
    if (report.actual_recorded_at) continue; // already logged

    due.push({
      submissionId: row.submission_id,
      reportId,
      title: submission?.title ?? null,
      redditUrl: submission?.reddit_url ?? "",
      permalink: row.permalink,
      postedAt: row.posted_at,
    });
  }

  return due;
}

export default async function OutcomesPage() {
  const due = await getDueOutcomes();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">Outcomes</h1>
        <p className="text-sm text-neutral-500">
          Posts you&rsquo;ve replied to whose card hasn&rsquo;t come back from
          grading yet. Recording the actual grade writes straight into
          ai_grading_reports — the same table the product uses for its
          own calibration — there&rsquo;s no separate local record.
        </p>
      </div>

      {due.length === 0 ? (
        <div className="rounded-lg border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">
          Nothing due for a follow-up check right now.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {due.map((item) => (
            <li
              key={item.submissionId}
              className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white px-4 py-3"
            >
              <div className="flex flex-col">
                <span className="font-medium">{item.title || item.redditUrl}</span>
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

              <form action={recordOutcome} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="report_id" value={item.reportId} />
                <label className="flex flex-col gap-1 text-xs text-neutral-500">
                  Company
                  <select
                    name="company"
                    required
                    defaultValue=""
                    className="rounded-md border border-neutral-300 px-2 py-1 text-sm"
                  >
                    <option value="" disabled>
                      Choose…
                    </option>
                    {GRADING_COMPANIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-neutral-500">
                  Grade
                  <input
                    type="number"
                    name="grade"
                    step="0.5"
                    min="1"
                    max="10"
                    required
                    className="w-20 rounded-md border border-neutral-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-neutral-500">
                  Cert # (optional)
                  <input
                    type="text"
                    name="cert"
                    className="w-32 rounded-md border border-neutral-300 px-2 py-1 text-sm"
                  />
                </label>
                <button
                  type="submit"
                  className="rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700"
                >
                  Record
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import Link from "next/link";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getReport, type GradingReport } from "@/lib/grading/client";
import { recordOutcome } from "./actions";
import { Age } from "@/components/Age";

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

const fieldClasses = "rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-ink focus:border-accent focus:outline-none";

export default async function OutcomesPage() {
  const due = await getDueOutcomes();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">Outcomes</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Posts you&rsquo;ve replied to whose card hasn&rsquo;t come back from grading yet. Recording
          the actual grade writes straight into ai_grading_reports — the same table the product uses
          for its own calibration — there&rsquo;s no separate local record.
        </p>
      </div>

      {due.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line p-10 text-center">
          <p className="text-sm text-ink-muted">Nothing due for a follow-up check right now.</p>
          <Link
            href="/queue"
            className="rounded-md border border-line px-4 py-2 text-sm font-medium hover:bg-surface-sunk"
          >
            Back to the queue
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {due.map((item) => (
            <li
              key={item.submissionId}
              className="flex flex-col gap-3 rounded-lg border border-line bg-surface px-4 py-3"
            >
              <div className="flex flex-col">
                <span className="font-medium text-ink">{item.title || item.redditUrl}</span>
                <span className="text-xs text-ink-muted">
                  Posted <Age since={item.postedAt} /> ago
                  {item.permalink && (
                    <>
                      {" · "}
                      <a
                        href={item.permalink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-accent hover:underline"
                      >
                        view thread
                      </a>
                    </>
                  )}
                </span>
              </div>

              <form action={recordOutcome} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="report_id" value={item.reportId} />
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Company
                  <select name="company" required defaultValue="" className={fieldClasses}>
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
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Grade
                  <input
                    type="number"
                    name="grade"
                    step="0.5"
                    min="1"
                    max="10"
                    required
                    className={`tnum w-20 ${fieldClasses}`}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Cert # (optional)
                  <input type="text" name="cert" className={`w-32 ${fieldClasses}`} />
                </label>
                <button
                  type="submit"
                  className="rounded-md bg-accent px-4 py-1.5 text-sm font-medium text-accent-ink hover:opacity-90"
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

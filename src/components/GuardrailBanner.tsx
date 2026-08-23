import type { GuardrailStatus } from "@/lib/guardrails";

interface GuardrailBannerProps {
  status: GuardrailStatus;
}

/**
 * Surfaces today's usage against the limits in lib/guardrails.ts (backed
 * by the dq_usage_today() Postgres function). Purely informational — it
 * warns the founder before he posts by hand, it does not block or
 * automate anything.
 */
export function GuardrailBanner({ status }: GuardrailBannerProps) {
  const commentsWarn = status.commentsRemainingToday === 0;

  return (
    <div className="flex flex-wrap gap-4 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-neutral-500">Comments posted today:</span>
        <span
          className={`font-medium ${commentsWarn ? "text-rose-600" : "text-neutral-900"}`}
        >
          {status.commentsToday} / {status.commentsPerDayLimit}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-neutral-500">Product mentions (last 4 posted):</span>
        <span
          className={`font-medium ${
            status.mentionsOverLimit ? "text-rose-600" : "text-neutral-900"
          }`}
        >
          {status.mentionsLastFour} / {status.mentionsLastFourLimit}
        </span>
      </div>
    </div>
  );
}

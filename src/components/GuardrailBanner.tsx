import type { GuardrailStatus } from "@/lib/guardrails";

interface GuardrailBannerProps {
  status: GuardrailStatus;
}

type Level = "quiet" | "warning" | "danger";

function levelFor(status: GuardrailStatus): Level {
  if (status.commentsRemainingToday === 0 || status.mentionsOverLimit) return "danger";
  if (status.commentsRemainingToday === 1 || status.mentionsLastFour === status.mentionsLastFourLimit) {
    return "warning";
  }
  return "quiet";
}

const LEVEL_CONTAINER: Record<Level, string> = {
  quiet: "border-transparent bg-transparent px-0 py-0",
  warning: "border-grade-fair bg-grade-fair-wash px-4 py-3",
  danger: "border-danger bg-danger-wash px-4 py-3",
};

/**
 * Informational only — these are soft limits the founder sees before he
 * decides whether to post by hand; nothing here blocks anything. Quiet
 * by design: when usage is nowhere near a limit this renders as a single
 * muted line, not a bordered banner, so it doesn't compete for attention
 * with the queue. It only escalates in weight and color as a limit
 * actually approaches.
 */
export function GuardrailBanner({ status }: GuardrailBannerProps) {
  const level = levelFor(status);

  if (level === "quiet") {
    return (
      <p className="text-xs text-ink-muted">
        <span className="tnum">
          {status.commentsToday}/{status.commentsPerDayLimit}
        </span>{" "}
        comments today · <span className="tnum">{status.mentionsLastFour}</span>/
        <span className="tnum">{status.mentionsLastFourLimit}</span> of last 4 mention ReverseHolo
      </p>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border text-sm ${LEVEL_CONTAINER[level]}`}>
      <div className="flex items-center gap-2">
        <span className="text-ink-muted">Comments posted today</span>
        <span className={`tnum font-semibold ${level === "danger" ? "text-danger" : "text-grade-fair"}`}>
          {status.commentsToday}/{status.commentsPerDayLimit}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-ink-muted">Product mentions, last 4</span>
        <span
          className={`tnum font-semibold ${status.mentionsOverLimit ? "text-danger" : "text-grade-fair"}`}
        >
          {status.mentionsLastFour}/{status.mentionsLastFourLimit}
        </span>
      </div>
    </div>
  );
}

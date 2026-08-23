import type { GuardrailStatus } from "@/lib/guardrails";

interface GuardrailBannerProps {
  status: GuardrailStatus;
}

/**
 * Surfaces today's usage against the limits in lib/guardrails.ts. Purely
 * informational — it warns the founder before he posts by hand, it does
 * not block or automate anything.
 */
export function GuardrailBanner({ status }: GuardrailBannerProps) {
  const draftsWarn = status.draftsCopiedRemaining === 0;

  return (
    <div className="flex flex-wrap gap-4 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-neutral-500">Drafts copied today:</span>
        <span
          className={`font-medium ${draftsWarn ? "text-rose-600" : "text-neutral-900"}`}
        >
          {status.draftsCopiedToday} / {status.draftsCopiedLimit}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-neutral-500">Product mentions (last 20):</span>
        <span
          className={`font-medium ${
            status.productMentionOverLimit ? "text-rose-600" : "text-neutral-900"
          }`}
        >
          {Math.round(status.productMentionRatio * 100)}% (limit{" "}
          {Math.round(status.productMentionLimit * 100)}%)
        </span>
      </div>
    </div>
  );
}

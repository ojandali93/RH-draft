export type PillTone = "neutral" | "info" | "success" | "warning" | "danger";

interface StatusPillProps {
  label: string;
  tone: PillTone;
  /** Small leading dot for at-a-glance shape+color reading, on by default. */
  dot?: boolean;
}

const TONE_CLASSES: Record<PillTone, string> = {
  neutral: "bg-surface-sunk text-ink-muted",
  info: "bg-accent-wash text-accent",
  success: "bg-grade-gem-wash text-grade-gem",
  warning: "bg-grade-fair-wash text-grade-fair",
  danger: "bg-danger-wash text-danger",
};

const DOT_CLASSES: Record<PillTone, string> = {
  neutral: "bg-ink-muted",
  info: "bg-accent",
  success: "bg-grade-gem",
  warning: "bg-grade-fair",
  danger: "bg-danger",
};

/**
 * The one status-pill shape used everywhere in the app. Status must read
 * from shape and color at a glance, not only from the text — every
 * instance gets the same rounded-pill shape and a leading color dot, and
 * only the tone (mapped from whatever status enum the caller has) and
 * label text change.
 */
export function StatusPill({ label, tone, dot = true }: StatusPillProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {dot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASSES[tone]}`} aria-hidden="true" />}
      {label}
    </span>
  );
}

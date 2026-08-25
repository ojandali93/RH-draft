import { gradeBand, GRADE_BAND_CLASSES } from "@/lib/gradeBand";

interface SubgradeBarProps {
  label: string;
  value: number | null;
}

const MAX = 10;

/**
 * One labelled horizontal meter for a subgrade (centering, corners,
 * edges, surface). Bars use the same grade-band colors as GradeBadge —
 * the fill is a measurement, not decoration.
 */
export function SubgradeBar({ label, value }: SubgradeBarProps) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, (value / MAX) * 100));
  const band = value === null ? null : gradeBand(value);

  return (
    <div className="flex items-center gap-3">
      <span className="w-20 shrink-0 text-xs text-ink-muted">{label}</span>
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunk"
        role="meter"
        aria-label={label}
        aria-valuenow={value ?? undefined}
        aria-valuemin={0}
        aria-valuemax={MAX}
      >
        <div
          className={`h-full rounded-full ${band ? GRADE_BAND_CLASSES[band].solidBg : "bg-ink-muted"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="tnum w-8 shrink-0 text-right text-xs font-medium text-ink">
        {value !== null ? value.toFixed(1) : "—"}
      </span>
    </div>
  );
}

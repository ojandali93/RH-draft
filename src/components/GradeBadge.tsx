import type { Subgrades } from "@/types";
import { gradeBand, GRADE_BAND_CLASSES, GRADE_BAND_LABEL } from "@/lib/gradeBand";
import { SubgradeBar } from "@/components/SubgradeBar";

interface GradeBadgeProps {
  predictedGrade: number | null;
  subgrades: Subgrades | null;
  confidence?: number | null;
}

const SUBGRADE_LABELS: Array<{ key: keyof Subgrades; label: string }> = [
  { key: "centering", label: "Centering" },
  { key: "corners", label: "Corners" },
  { key: "edges", label: "Edges" },
  { key: "surface", label: "Surface" },
];

/**
 * The hero element of the review screen — modeled on a graded-card slab:
 * a brand label, one large mono numeral, and a band color that reads the
 * verdict before the digits are even parsed.
 */
export function GradeBadge({ predictedGrade, subgrades, confidence }: GradeBadgeProps) {
  if (predictedGrade === null) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-dashed border-line px-4 py-3 text-sm text-ink-muted">
        Not analyzed yet
      </div>
    );
  }

  const band = gradeBand(predictedGrade);
  const classes = GRADE_BAND_CLASSES[band];

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <div
        className={`flex flex-col items-center gap-1 rounded-xl border-2 px-6 py-4 ${classes.border} ${classes.bg}`}
      >
        <span className="text-[10px] font-semibold tracking-[0.2em] text-ink-muted uppercase">
          ReverseHolo AI
        </span>
        <span className={`tnum text-5xl leading-none font-bold ${classes.text}`}>
          {predictedGrade.toFixed(1)}
        </span>
        <span className={`text-xs font-semibold tracking-wide uppercase ${classes.text}`}>
          {GRADE_BAND_LABEL[band]}
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-2">
        {subgrades && (
          <div className="flex flex-col gap-1.5">
            {SUBGRADE_LABELS.map(({ key, label }) => (
              <SubgradeBar key={key} label={label} value={subgrades[key]} />
            ))}
          </div>
        )}
        {typeof confidence === "number" && (
          <span className="text-xs text-ink-muted">
            Model confidence <span className="tnum font-medium text-ink">{confidence.toFixed(2)}</span>
          </span>
        )}
      </div>
    </div>
  );
}

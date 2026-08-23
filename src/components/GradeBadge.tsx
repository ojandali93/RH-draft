import type { Subgrades } from "@/types";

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

function gradeColor(grade: number): string {
  if (grade >= 9) return "bg-emerald-100 text-emerald-800 border-emerald-300";
  if (grade >= 7) return "bg-amber-100 text-amber-800 border-amber-300";
  return "bg-rose-100 text-rose-800 border-rose-300";
}

export function GradeBadge({
  predictedGrade,
  subgrades,
  confidence,
}: GradeBadgeProps) {
  if (predictedGrade === null) {
    return (
      <span className="inline-flex items-center rounded-full border border-dashed border-neutral-300 px-3 py-1 text-sm text-neutral-500">
        Not analyzed yet
      </span>
    );
  }

  return (
    <div className="inline-flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${gradeColor(
            predictedGrade
          )}`}
        >
          Predicted {predictedGrade.toFixed(1)}
        </span>
        {typeof confidence === "number" && (
          // ai_grading_reports.confidence's scale isn't documented in the
          // grading client's types — shown raw rather than guessing it's a
          // 0-1 ratio and multiplying into a wrong-looking percentage.
          <span className="text-xs text-neutral-500">
            confidence {confidence.toFixed(2)}
          </span>
        )}
      </div>
      {subgrades && (
        <dl className="grid grid-cols-4 gap-2 text-xs">
          {SUBGRADE_LABELS.map(({ key, label }) => (
            <div key={key} className="flex flex-col items-center gap-0.5">
              <dt className="text-neutral-500">{label}</dt>
              <dd className="font-medium text-neutral-900">
                {subgrades[key]?.toFixed?.(1) ?? "—"}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

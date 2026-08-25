/**
 * Grade-band semantics, shared by GradeBadge, subgrade bars, and any
 * other place a numeric grade needs a color. Deliberately separate from
 * the app's --accent token (see globals.css) — the accent means "this is
 * the app," these colors mean "this is what the measurement says."
 */

export type GradeBand = "gem" | "strong" | "fair" | "weak";

/** 9.5–10 gem · 9 strong · 7–8.5 fair · below 7 weak. */
export function gradeBand(grade: number): GradeBand {
  if (grade >= 9.5) return "gem";
  if (grade >= 9) return "strong";
  if (grade >= 7) return "fair";
  return "weak";
}

export const GRADE_BAND_LABEL: Record<GradeBand, string> = {
  gem: "Gem",
  strong: "Strong",
  fair: "Fair",
  weak: "Weak",
};

/**
 * Tailwind utility fragments keyed by band, spelled out literally (never
 * built with string concatenation) so Tailwind's build-time content
 * scanner can actually find and generate them.
 */
export const GRADE_BAND_CLASSES: Record<
  GradeBand,
  { text: string; bg: string; solidBg: string; border: string }
> = {
  gem: {
    text: "text-grade-gem",
    bg: "bg-grade-gem-wash",
    solidBg: "bg-grade-gem",
    border: "border-grade-gem",
  },
  strong: {
    text: "text-grade-strong",
    bg: "bg-grade-strong-wash",
    solidBg: "bg-grade-strong",
    border: "border-grade-strong",
  },
  fair: {
    text: "text-grade-fair",
    bg: "bg-grade-fair-wash",
    solidBg: "bg-grade-fair",
    border: "border-grade-fair",
  },
  weak: {
    text: "text-grade-weak",
    bg: "bg-grade-weak-wash",
    solidBg: "bg-grade-weak",
    border: "border-grade-weak",
  },
};

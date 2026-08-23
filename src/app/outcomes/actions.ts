"use server";

import { revalidatePath } from "next/cache";
import { recordActualGrade } from "@/lib/grading/client";

const VALID_COMPANIES = ["PSA", "BGS", "CGC", "SGC", "TAG"] as const;
type GradingCompany = (typeof VALID_COMPANIES)[number];

function isGradingCompany(value: string): value is GradingCompany {
  return (VALID_COMPANIES as readonly string[]).includes(value);
}

/**
 * Records the grade a Reddit-sourced card actually received. There is no
 * local outcomes table — this calls straight into the product's own
 * calibration loop (PATCH /api/v1/grading/ai-reports/:id/actual on
 * ai_grading_reports), so Reddit-sourced grades land in the same dataset
 * the product uses for itself.
 */
export async function recordOutcome(formData: FormData) {
  const reportId = formData.get("report_id")?.toString();
  const company = formData.get("company")?.toString();
  const gradeRaw = formData.get("grade")?.toString();
  const cert = formData.get("cert")?.toString().trim() || undefined;

  if (!reportId) {
    throw new Error("Missing report id.");
  }
  if (!company || !isGradingCompany(company)) {
    throw new Error("Choose a grading company.");
  }
  const grade = Number(gradeRaw);
  if (!Number.isFinite(grade)) {
    throw new Error("Enter a valid grade.");
  }

  await recordActualGrade(reportId, company, grade, cert);
  revalidatePath("/outcomes");
}

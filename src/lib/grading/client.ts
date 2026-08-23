import type { GradingResult } from "@/types";

/**
 * Client for the founder's own card-grading model, reached over HTTP at
 * GRADING_API_URL. This is a separate, pre-existing service — not part
 * of this repo — so there is nothing to stand up locally to make this
 * real; it's wired to the shape that service is expected to return.
 */

export interface GradeCardParams {
  /** Storage paths (in the `cards` bucket) of the images to grade. */
  imagePaths: string[];
  /** Optional free-text context the founder typed in on /submit. */
  note?: string;
}

export async function gradeCard(
  params: GradeCardParams
): Promise<GradingResult> {
  const apiUrl = process.env.GRADING_API_URL;
  const apiKey = process.env.GRADING_API_KEY;

  if (!apiUrl) {
    throw new Error("GRADING_API_URL is not set.");
  }

  // TODO: this is the real integration point once the grading model's
  // HTTP contract is finalized. It is intentionally not implemented
  // with placeholder/fake data — callers (see src/app/api/analyze/route.ts)
  // must treat a missing implementation as a hard error, not a silent
  // fake success.
  //
  // Expected real implementation, roughly:
  //
  //   const res = await fetch(`${apiUrl}/grade`, {
  //     method: "POST",
  //     headers: {
  //       "content-type": "application/json",
  //       ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
  //     },
  //     body: JSON.stringify(params),
  //   });
  //   if (!res.ok) throw new Error(`grading API ${res.status}`);
  //   return (await res.json()) as GradingResult;

  void apiKey;
  void params;
  throw new Error(
    "gradeCard() is not implemented yet — GRADING_API_URL contract is pending. " +
      "See the TODO in src/lib/grading/client.ts."
  );
}

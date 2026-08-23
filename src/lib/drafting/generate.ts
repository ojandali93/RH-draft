import Anthropic from "@anthropic-ai/sdk";
import type { toDraftFacts } from "@/lib/grading/client";
import { COMMENT_POLICY_SYSTEM_PROMPT } from "./prompt";

const MODEL = "claude-opus-5";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not set.");
  }
  if (!client) {
    client = new Anthropic();
  }
  return client;
}

/** The exact shape lib/grading/client.ts's toDraftFacts() produces. */
export type DraftFacts = ReturnType<typeof toDraftFacts>;

export interface GenerateDraftParams {
  facts: DraftFacts;
  /** Post title / context, so the draft can reference the actual card. */
  postTitle?: string | null;
  /** Note the founder typed in on /submit, if any. */
  note?: string | null;
}

/**
 * Renders the facts toDraftFacts() extracted from a completed
 * ai_grading_reports row into the plain-text block Claude sees. Only
 * fields actually present on the report are included — this is what
 * keeps rule 6 in the prompt ("never fabricate a detail not present in
 * the grading model's output") enforceable rather than aspirational.
 */
function formatFacts(facts: DraftFacts): string {
  const lines: string[] = [];

  if (facts.displayScore != null) {
    lines.push(`Overall predicted score: ${facts.displayScore}/10`);
  }
  if (facts.tpScore != null) {
    lines.push(`TruePoint score: ${facts.tpScore}/100`);
  }
  lines.push(
    `Subgrades — centering: ${facts.subgrades.centering ?? "n/a"}, ` +
      `corners: ${facts.subgrades.corners ?? "n/a"}, ` +
      `edges: ${facts.subgrades.edges ?? "n/a"}, ` +
      `surface: ${facts.subgrades.surface ?? "n/a"}`
  );
  if (facts.centeringRatio.front || facts.centeringRatio.back) {
    lines.push(
      `Centering ratio — front: ${facts.centeringRatio.front ?? "n/a"}, ` +
        `back: ${facts.centeringRatio.back ?? "n/a"}`
    );
  }
  if (facts.predictedPsa != null) lines.push(`Predicted PSA grade: ${facts.predictedPsa}`);
  if (facts.predictedBgs != null) lines.push(`Predicted BGS grade: ${facts.predictedBgs}`);
  if (facts.predictedCgc != null) lines.push(`Predicted CGC grade: ${facts.predictedCgc}`);
  if (facts.issues.length > 0) {
    lines.push(`Issues noted: ${facts.issues.join("; ")}`);
  }
  if (facts.strengths.length > 0) {
    lines.push(`Strengths noted: ${facts.strengths.join("; ")}`);
  }
  if (facts.confidence != null) {
    lines.push(`Model confidence: ${facts.confidence}`);
  }
  lines.push(`Verdict: ${facts.verdict} — ${facts.verdictReason}`);

  return lines.join("\n");
}

/**
 * Calls Claude to draft a suggested reply body. Returns plain text only —
 * this function has no knowledge of Reddit's API and cannot post
 * anything; the caller (POST /api/draft) persists the result to the
 * dq_drafts table for a human to read, edit, and copy by hand.
 */
export async function generateDraft(params: GenerateDraftParams): Promise<string> {
  const { facts, postTitle, note } = params;

  const userContent = [
    postTitle ? `Post title: ${postTitle}` : null,
    note ? `Founder's note: ${note}` : null,
    formatFacts(facts),
  ]
    .filter(Boolean)
    .join("\n\n");

  const response = await getClient().messages.create({
    model: MODEL,
    max_tokens: 1024,
    system: COMMENT_POLICY_SYSTEM_PROMPT,
    messages: [{ role: "user", content: userContent }],
  });

  const textBlock = response.content.find(
    (block): block is Anthropic.TextBlock => block.type === "text"
  );

  if (!textBlock) {
    throw new Error("Claude response contained no text block.");
  }

  return textBlock.text.trim();
}

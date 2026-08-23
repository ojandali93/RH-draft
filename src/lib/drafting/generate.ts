import Anthropic from "@anthropic-ai/sdk";
import type { CardAnalysis } from "@/types";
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

export interface GenerateDraftParams {
  analysis: Pick<
    CardAnalysis,
    "predicted_grade" | "subgrades" | "confidence" | "model_version"
  >;
  /** Post title / context, so the draft can reference the actual card. */
  postTitle?: string | null;
  /** Note the founder typed in on /submit, if any. */
  note?: string | null;
}

/**
 * Calls Claude to draft a suggested reply body. Returns plain text only —
 * this function has no knowledge of Reddit's API and cannot post
 * anything; the caller (POST /api/draft) persists the result to the
 * `drafts` table for a human to read, edit, and copy by hand.
 */
export async function generateDraft(
  params: GenerateDraftParams
): Promise<string> {
  const { analysis, postTitle, note } = params;

  const userContent = [
    postTitle ? `Post title: ${postTitle}` : null,
    note ? `Founder's note: ${note}` : null,
    `Grading model version: ${analysis.model_version}`,
    `Predicted grade: ${analysis.predicted_grade}`,
    `Subgrades: centering ${analysis.subgrades.centering}, corners ${analysis.subgrades.corners}, edges ${analysis.subgrades.edges}, surface ${analysis.subgrades.surface}`,
    `Confidence: ${analysis.confidence}`,
  ]
    .filter(Boolean)
    .join("\n");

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

/**
 * ReverseHolo grading client for the draft queue.
 *
 * Path: src/lib/grading/client.ts
 *
 * AUTH MODEL
 * ----------
 * The ReverseHolo backend authenticates with `supabase.auth.getUser(token)` —
 * so the "JWT" it expects is just a Supabase Auth access token. There is no
 * API-key path in the backend, and you don't need one: we sign in as a
 * dedicated service user and use the access token it returns.
 *
 * Tokens last 1 hour; this caches and refreshes automatically.
 *
 * SERVER-SIDE ONLY. The service credentials must never reach the browser —
 * import this from route handlers and server actions, never from a component.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const API_BASE = process.env.GRADING_API_URL!; // https://<your-api>/api/v1
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
// Legacy key names — this project uses anon / service_role JWTs, which remain
// valid. If you ever migrate to sb_publishable_ / sb_secret_ keys, only these
// two lines change.
const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const SERVICE_EMAIL = process.env.RH_SERVICE_EMAIL!;
const SERVICE_PASSWORD = process.env.RH_SERVICE_PASSWORD!;

/* ------------------------------------------------------------------ */
/* Types — mirrored from the backend's GradingAnalysis                 */
/* ------------------------------------------------------------------ */

export interface GradingPredictions {
  psa: { grade: number; label: string };
  bgs: { grade: number; label: string; isBlackLabel: boolean };
  cgc: { grade: number; label: string; isPristine: boolean };
  tag: { grade: number; label: string; isPristine: boolean; score1000: number };
}

export interface GradingReport {
  id: string;
  status: "processing" | "completed" | "failed";
  /** TP score on the 1–10 display scale, e.g. 9.6 */
  overall_score: number | null;
  /** 0–100 canonical score */
  tp_score: number | null;
  /** these are stored on a 1–10 scale (backend divides the 0–100 by 10) */
  centering: number | null;
  corners: number | null;
  edges: number | null;
  surface: number | null;
  centering_ratio_front: string | null;
  centering_ratio_back: string | null;
  predictions: GradingPredictions | Record<string, never>;
  issues: string[];
  strengths: string[];
  confidence: number | null;
  notes: string | null;
  recommendation: "grade" | "skip" | "borderline";
  recommendation_reason: string;
  front_image: string | null;
  back_image: string | null;
  created_at: string;
}

export interface AnalyzeInput {
  frontBase64: string;
  frontMime?: string;
  backBase64: string;
  backMime?: string;
  cardName?: string;
  setName?: string;
}

/**
 * Thrown for any non-OK response from the grading API, carrying the real
 * HTTP status so callers (route handlers) can distinguish "the grading
 * API's writeLimiter kicked in" (429 — expected under load, 200
 * requests/15min) from an actual failure, and surface each with its own
 * clear message instead of a generic "request failed."
 */
export class GradingApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GradingApiError";
  }
}

/* ------------------------------------------------------------------ */
/* Token management                                                    */
/* ------------------------------------------------------------------ */

let authClient: SupabaseClient | null = null;
let adminClient: SupabaseClient | null = null;
let cachedToken: string | null = null;
let tokenExpiresAt = 0;
let serviceUserId: string | null = null;

function getAuthClient(): SupabaseClient {
  if (!authClient) {
    authClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return authClient;
}

/** Service-role client. Bypasses RLS — server-side only, never import in a component. */
function getAdminClient(): SupabaseClient {
  if (!adminClient) {
    adminClient = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return adminClient;
}

async function getAccessToken(force = false): Promise<string> {
  if (!force && cachedToken && Date.now() < tokenExpiresAt - 60_000) {
    return cachedToken;
  }

  const { data, error } = await getAuthClient().auth.signInWithPassword({
    email: SERVICE_EMAIL,
    password: SERVICE_PASSWORD,
  });

  if (error || !data.session) {
    throw new Error(
      `Grading service auth failed: ${error?.message ?? "no session returned"}. ` +
        `Check RH_SERVICE_EMAIL / RH_SERVICE_PASSWORD, and that the service ` +
        `user's email is confirmed in Supabase.`,
    );
  }

  cachedToken = data.session.access_token;
  tokenExpiresAt = (data.session.expires_at ?? 0) * 1000;
  serviceUserId = data.user?.id ?? null;
  return cachedToken;
}

/** The service user's UUID, needed to scope direct DB reads. */
async function getServiceUserId(): Promise<string> {
  if (!serviceUserId) await getAccessToken(true);
  if (!serviceUserId) throw new Error("Could not resolve service user id");
  return serviceUserId;
}

async function api<T>(
  path: string,
  init: RequestInit = {},
  retryOn401 = true,
): Promise<T> {
  const token = await getAccessToken();

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...init.headers,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });

  // Token expired mid-flight — mint a fresh one and retry exactly once.
  if (res.status === 401 && retryOn401) {
    await getAccessToken(true);
    return api<T>(path, init, false);
  }

  if (res.status === 403) {
    const body = await res.text();
    throw new GradingApiError(
      403,
      `Grading API refused (403): ${body}\n` +
        `The service user likely lacks the 'ai_grading' feature. It needs an ` +
        `active 'collector' or 'pro' subscription row — see the setup notes.`,
    );
  }

  if (res.status === 429) {
    // writeLimiter: 200 requests / 15 minutes. Expected under real usage,
    // not a bug — give callers a message worth showing as-is rather than
    // a generic "request failed."
    throw new GradingApiError(
      429,
      "The grading API's rate limit was hit (200 requests / 15 minutes). Wait a few minutes and try again.",
    );
  }

  if (!res.ok) {
    throw new GradingApiError(
      res.status,
      `Grading API ${path} failed (${res.status}): ${await res.text()}`,
    );
  }

  return res.json() as Promise<T>;
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Kick off an analysis. Returns immediately with a report id — the backend
 * runs Gemini in the background and it takes 30–120 seconds.
 */
export async function startAnalysis(input: AnalyzeInput): Promise<string> {
  const body = await api<{ data: { reportId: string; status: string } }>(
    "/grading/ai-analyze",
    {
      method: "POST",
      body: JSON.stringify({
        frontBase64: input.frontBase64,
        frontMime: input.frontMime ?? "image/jpeg",
        backBase64: input.backBase64,
        backMime: input.backMime ?? "image/jpeg",
        cardName: input.cardName ?? null,
        setName: input.setName ?? null,
      }),
    },
  );
  return body.data.reportId;
}

/**
 * Fetch one report by id, straight from Postgres.
 *
 * WHY NOT THE API: `GET /grading/ai-reports` returns only the 50 most recent
 * reports for the user, and the backend has no fetch-one-by-id route. Polling
 * by scanning that list works until report 51 exists, then a report in flight
 * silently falls out of the window and polling times out with no useful error.
 * Reading the row directly is correct at any volume and doesn't hammer the API
 * with a 50-row query every 5 seconds.
 *
 * Scoped to the service user's own rows even though the service role could
 * read anything — keeps the blast radius small if this is ever misused.
 */
export async function getReport(
  reportId: string,
): Promise<GradingReport | null> {
  const userId = await getServiceUserId();

  const { data, error } = await getAdminClient()
    .from("ai_grading_reports")
    .select("*")
    .eq("id", reportId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error)
    throw new Error(`Failed to read report ${reportId}: ${error.message}`);
  return (data as GradingReport) ?? null;
}

/** Recent reports for the service user. Uses the API's own list route. */
export async function listReports(): Promise<GradingReport[]> {
  const body = await api<{ data: GradingReport[] }>("/grading/ai-reports");
  return body.data ?? [];
}

/**
 * Poll until the report completes or fails.
 *
 * Gemini typically takes 30–120s. Do NOT call this inside a Vercel serverless
 * function — you'll hit the execution timeout. Kick off the analysis in one
 * request, store the reportId, and poll from the client or a background job.
 */
export async function waitForReport(
  reportId: string,
  { timeoutMs = 180_000, intervalMs = 5_000 } = {},
): Promise<GradingReport> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const report = await getReport(reportId);

    if (report?.status === "completed") return report;
    if (report?.status === "failed") {
      throw new Error(
        `Grading failed for ${reportId}: ${report.recommendation_reason}`,
      );
    }

    await new Promise((r) => setTimeout(r, intervalMs));
  }

  throw new Error(
    `Grading timed out after ${timeoutMs}ms for report ${reportId}`,
  );
}

/**
 * Record the grade a card actually received.
 *
 * NOTE: the backend already has the calibration loop built — actual_grade,
 * actual_company, actual_cert and actual_recorded_at all live on
 * ai_grading_reports. The draft queue should call this rather than keeping a
 * parallel `outcomes` table.
 */
export async function recordActualGrade(
  reportId: string,
  company: "PSA" | "BGS" | "CGC" | "SGC" | "TAG",
  grade: number,
  cert?: string,
): Promise<void> {
  await api(`/grading/ai-reports/${reportId}/actual`, {
    method: "PATCH",
    body: JSON.stringify({ company, grade, cert: cert ?? null }),
  });
}

/* ------------------------------------------------------------------ */
/* Helpers for the drafting prompt                                     */
/* ------------------------------------------------------------------ */

/**
 * Flatten a report into the facts the draft writer is allowed to cite.
 * Everything here came from the model — the prompt must not invent beyond it.
 */
export function toDraftFacts(r: GradingReport) {
  const p = r.predictions as GradingPredictions;
  return {
    tpScore: r.tp_score,
    displayScore: r.overall_score,
    subgrades: {
      centering: r.centering,
      corners: r.corners,
      edges: r.edges,
      surface: r.surface,
    },
    centeringRatio: {
      front: r.centering_ratio_front,
      back: r.centering_ratio_back,
    },
    predictedPsa: p?.psa?.grade ?? null,
    predictedBgs: p?.bgs?.grade ?? null,
    predictedCgc: p?.cgc?.grade ?? null,
    issues: r.issues ?? [],
    strengths: r.strengths ?? [],
    confidence: r.confidence,
    verdict: r.recommendation,
    verdictReason: r.recommendation_reason,
  };
}

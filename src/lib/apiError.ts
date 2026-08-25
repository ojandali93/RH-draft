import { NextResponse } from "next/server";
import { GradingApiError } from "@/lib/grading/client";

/**
 * Every /api/* route responds with this shape on failure — { error, detail? }
 * — and this always logs server-side first, with enough context (a
 * submission/analysis id, the route) to find the failure later. No route
 * should ever hand back a bare 500 with nothing in the response body or
 * the server log.
 */
export function apiError(
  status: number,
  error: string,
  opts: { context: string; cause?: unknown; detail?: string } = { context: "unknown" }
) {
  console.error(`[api] ${opts.context} -> ${status}: ${error}`, opts.cause ?? "");
  const body: { error: string; detail?: string } = { error };
  if (opts.detail) body.detail = opts.detail;
  return NextResponse.json(body, { status });
}

/**
 * Turns a caught error into a structured response, using the real HTTP
 * status and message from GradingApiError (in particular 429 — the
 * grading API's writeLimiter) when available, and a generic 502
 * otherwise. Always logs.
 */
export function apiErrorFromCaught(err: unknown, context: string, fallbackStatus = 502) {
  if (err instanceof GradingApiError) {
    return apiError(err.status, err.message, { context, cause: err });
  }
  const message = err instanceof Error ? err.message : "Request failed.";
  return apiError(fallbackStatus, message, { context, cause: err });
}

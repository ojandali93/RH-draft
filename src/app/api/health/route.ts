import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";

/**
 * GET /api/health
 *
 * The one route excluded from auth (see middleware.ts) — Render's health
 * check hits this with no session. Deliberately does more than return
 * 200: a process that's up but can't reach Postgres is not healthy, and
 * a blind 200 would hide exactly that failure mode from Render's health
 * checks. Calls dq_usage_today(), the same cheap RPC lib/guardrails.ts
 * already uses — it always returns a row with no dependency on any
 * table having data yet, so it doubles as confirmation the draft-queue
 * migration is actually applied.
 */
export async function GET() {
  try {
    const supabase = createServiceRoleClient();
    const { error } = await supabase.rpc("dq_usage_today").single();

    if (error) {
      console.error("[health] dq_usage_today() failed:", error.message);
      return NextResponse.json(
        { status: "error", error: "Supabase reachability check failed." },
        { status: 503 }
      );
    }

    return NextResponse.json({ status: "ok" });
  } catch (err) {
    console.error("[health] unexpected failure:", err);
    return NextResponse.json(
      { status: "error", error: "Health check threw unexpectedly." },
      { status: 503 }
    );
  }
}

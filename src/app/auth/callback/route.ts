import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * GET /auth/callback
 *
 * Where the magic link from login/actions.ts lands. Exchanges the PKCE
 * code for a session (writing the session cookie via the same
 * cookie-aware client used everywhere else server-side) and redirects
 * into the app. middleware.ts re-checks the signed-in user's email
 * against ALLOWED_EMAIL on every subsequent request regardless of how
 * the session was established, so this route doesn't need to duplicate
 * that check to be safe — it only needs to not crash on a bad code.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") || "/queue";

  if (code) {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(next, url.origin));
    }
    console.error("[auth/callback] exchangeCodeForSession failed:", error.message);
  }

  return NextResponse.redirect(new URL("/login?error=1", url.origin));
}

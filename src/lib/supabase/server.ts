import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

/**
 * Server Component / Route Handler client, scoped to the current
 * request's cookies. Uses the anon key — RLS still applies, so this
 * client alone cannot read or write app tables (see migration 0001).
 * Use this for anything that should respect a real user session, once
 * this single-user tool has one.
 */
export async function createServerSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY."
    );
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component with no response to attach
          // cookies to — safe to ignore if middleware refreshes the
          // session, which this single-user app does not yet have.
        }
      },
    },
  });
}

/**
 * Privileged server-only client using the service role key, which
 * bypasses RLS entirely. This is how the app's own API routes read and
 * write submissions/analyses/drafts — there is no per-end-user RLS
 * policy layer because there is exactly one user (see migration 0001's
 * comment on RLS). Never import this file from a Client Component; the
 * service role key must never reach the browser.
 */
export function createServiceRoleClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY."
    );
  }

  return createSupabaseClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

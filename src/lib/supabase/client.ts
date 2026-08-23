"use client";

import { createBrowserClient } from "@supabase/ssr";

/**
 * Browser-side Supabase client, using the anon key. Since RLS grants
 * nothing to `anon` (see supabase/migrations/0001_draft_queue.sql), this
 * client can authenticate but cannot read or write dq_* tables directly —
 * all data access goes through the server (see lib/supabase/server.ts).
 */
export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY."
    );
  }

  return createBrowserClient(url, anonKey);
}

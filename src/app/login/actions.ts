"use server";

import { headers } from "next/headers";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export interface SendLinkState {
  ok: boolean;
  message: string;
}

/**
 * Sends a magic-link email via Supabase Auth — no password to set,
 * forget, or reset, which keeps this a single-user tool rather than the
 * start of a real account system. `shouldCreateUser: false` means this
 * can never sign up a new user; exactly one Auth user (the founder's,
 * created once by hand in the Supabase dashboard) can ever receive a
 * link, and only if their address matches ALLOWED_EMAIL. Rejecting a
 * mismatched address here, before ever calling Supabase, means no other
 * email address is ever sent anything by this app.
 */
export async function sendMagicLink(
  _prev: SendLinkState,
  formData: FormData
): Promise<SendLinkState> {
  const email = formData.get("email")?.toString().trim().toLowerCase();
  const allowedEmail = process.env.ALLOWED_EMAIL?.trim().toLowerCase();

  if (!email) {
    return { ok: false, message: "Enter an email address." };
  }
  if (!allowedEmail) {
    console.error("[login] ALLOWED_EMAIL is not configured.");
    return { ok: false, message: "Sign-in isn't configured yet." };
  }
  if (email !== allowedEmail) {
    return { ok: false, message: "This app is restricted to a single address." };
  }

  const hdrs = await headers();
  const host = hdrs.get("host");
  const proto = hdrs.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const redirectTo = `${proto}://${host}/auth/callback`;

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
  });

  if (error) {
    console.error("[login] signInWithOtp failed:", error.message);
    return { ok: false, message: "Couldn't send the sign-in link. Try again." };
  }

  return { ok: true, message: "Check your email for a sign-in link." };
}

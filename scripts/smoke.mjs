#!/usr/bin/env node
/**
 * Connection smoke test. Put at scripts/smoke.mjs, run with:
 *
 *   node --env-file=.env.local scripts/smoke.mjs
 *
 * Checks each dependency in isolation so a failure tells you which one broke
 * instead of surfacing as a generic error three screens deep in the app.
 * Read-only apart from the Anthropic ping — it creates nothing.
 */

import { createClient } from "@supabase/supabase-js";

const c = {
  ok: (s) => `\x1b[32m✓\x1b[0m ${s}`,
  bad: (s) => `\x1b[31m✗\x1b[0m ${s}`,
  warn: (s) => `\x1b[33m•\x1b[0m ${s}`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
};

let failures = 0;
const fail = (msg, hint) => {
  failures++;
  console.log(c.bad(msg));
  if (hint) console.log(c.dim(`    ${hint}`));
};
const pass = (msg, detail) => {
  console.log(c.ok(msg) + (detail ? c.dim(` — ${detail}`) : ""));
};

/* ── 1. env vars present and well-formed ─────────────────────────────── */

console.log("\nEnvironment\n");

const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "GRADING_API_URL",
  "RH_SERVICE_EMAIL",
  "RH_SERVICE_PASSWORD",
  "ANTHROPIC_API_KEY",
];

for (const key of REQUIRED) {
  const v = process.env[key];
  if (!v) {
    fail(`${key} is missing`);
    continue;
  }
  if (v.includes("...")) {
    fail(
      `${key} contains "..." — it's truncated`,
      "Re-copy the full value; a partial key never authenticates.",
    );
    continue;
  }
  pass(key, `${v.length} chars`);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (url && !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url)) {
  fail(
    "NEXT_PUBLIC_SUPABASE_URL should be the bare project host",
    `Got "${url}". Expected https://<ref>.supabase.co with no path — supabase-js appends /rest/v1 itself.`,
  );
}

if (
  process.env.GRADING_API_URL &&
  !process.env.GRADING_API_URL.includes("/api/v1")
) {
  console.log(
    c.warn(
      "GRADING_API_URL doesn't contain /api/v1 — routes are mounted under it",
    ),
  );
}

if (process.env.GRADING_API_KEY) {
  console.log(
    c.warn(
      "GRADING_API_KEY is set but unused — the backend has no API-key auth. Safe to delete.",
    ),
  );
}

if (failures) {
  console.log(
    `\n\x1b[31m${failures} problem(s) — fix these before the rest can run.\x1b[0m\n`,
  );
  process.exit(1);
}

/* ── 2. Supabase: schema and bucket ──────────────────────────────────── */

console.log("\nSupabase\n");

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
);

for (const table of [
  "dq_submissions",
  "dq_analyses",
  "dq_drafts",
  "dq_posted_comments",
]) {
  const { error } = await admin.from(table).select("id").limit(1);
  if (error) fail(`table ${table}`, error.message);
  else pass(`table ${table}`);
}

{
  const { data, error } = await admin.rpc("dq_usage_today");
  if (error) fail("function dq_usage_today()", error.message);
  else {
    const row = Array.isArray(data) ? data[0] : data;
    pass("function dq_usage_today()", `${row?.comments_today ?? 0} today`);
  }
}

{
  const { data, error } = await admin.storage.getBucket("dq-cards");
  if (error) fail("bucket dq-cards", error.message);
  else if (data.public)
    fail(
      "bucket dq-cards is PUBLIC",
      "Must be private — these are other people's photos.",
    );
  else pass("bucket dq-cards", "private");
}

{
  // Product table the outcome tracker writes to.
  const { error } = await admin
    .from("ai_grading_reports")
    .select("id")
    .limit(1);
  if (error)
    fail(
      "table ai_grading_reports",
      `${error.message} — are you in the ReverseHolo project?`,
    );
  else pass("table ai_grading_reports", "product schema reachable");
}

/* ── 3. Service user: auth + plan gate ───────────────────────────────── */

console.log("\nGrading service account\n");

const anon = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  { auth: { persistSession: false } },
);

let token = null;
let userId = null;

{
  const { data, error } = await anon.auth.signInWithPassword({
    email: process.env.RH_SERVICE_EMAIL,
    password: process.env.RH_SERVICE_PASSWORD,
  });
  if (error || !data.session) {
    fail(
      "service user sign-in",
      `${error?.message}. Check the password, and that "Auto Confirm User" was ticked.`,
    );
  } else {
    token = data.session.access_token;
    userId = data.user.id;
    const role = data.user.app_metadata?.role ?? "user";
    pass("service user sign-in", `${userId.slice(0, 8)}… role=${role}`);
    if (role === "admin") {
      console.log(
        c.warn(
          "  This account is an admin. It only needs ai_grading — consider downgrading.",
        ),
      );
    }
  }
}

if (userId) {
  const { data, error } = await admin
    .from("subscriptions")
    .select("plan, status, platform, current_period_end")
    .eq("user_id", userId)
    .in("status", ["active", "trialing"]);

  if (error) fail("subscription lookup", error.message);
  else if (!data.length) {
    fail(
      "no active subscription for the service user",
      "requireFeature(..., 'ai_grading') needs collector or pro. Run the insert at the bottom of 0001_draft_queue.sql.",
    );
  } else {
    const best = data.find((r) => r.plan === "pro") ?? data[0];
    pass("subscription", `${best.plan} / ${best.status} / ${best.platform}`);
    if (!["collector", "pro"].includes(best.plan)) {
      fail("plan too low for ai_grading", "Needs collector or higher.");
    }
  }
}

/* ── 4. Grading API reachable and accepting the token ────────────────── */

console.log("\nReverseHolo API\n");

if (token) {
  const base = process.env.GRADING_API_URL.replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/grading/ai-reports`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401)
      fail(
        "GET /grading/ai-reports",
        "401 — token rejected. Wrong project, or the API validates against a different Supabase instance.",
      );
    else if (res.status === 403)
      fail(
        "GET /grading/ai-reports",
        "403 — plan gate. See the subscription check above.",
      );
    else if (!res.ok)
      fail("GET /grading/ai-reports", `${res.status} ${await res.text()}`);
    else {
      const body = await res.json();
      pass(
        "GET /grading/ai-reports",
        `${body.data?.length ?? 0} existing reports`,
      );
    }
  } catch (err) {
    fail(
      "GET /grading/ai-reports",
      `${err.message} — is GRADING_API_URL correct and the server running?`,
    );
  }
}

/* ── 5. Anthropic ────────────────────────────────────────────────────── */

console.log("\nAnthropic\n");

try {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5",
      max_tokens: 8,
      messages: [{ role: "user", content: "reply with OK" }],
    }),
  });
  if (res.status === 401) fail("Anthropic auth", "401 — key rejected.");
  else if (res.status === 400) {
    const b = await res.json();
    if (/credit|balance/i.test(JSON.stringify(b)))
      fail("Anthropic credits", "Key is valid but the account has no credit.");
    else fail("Anthropic", JSON.stringify(b).slice(0, 200));
  } else if (!res.ok)
    fail("Anthropic", `${res.status} ${(await res.text()).slice(0, 200)}`);
  else pass("Anthropic", "key valid, credits available");
} catch (err) {
  fail("Anthropic", err.message);
}

/* ── Result ──────────────────────────────────────────────────────────── */

console.log(
  failures === 0
    ? `\n\x1b[32mAll checks passed.\x1b[0m Reddit is intentionally not tested — access is pending.\n`
    : `\n\x1b[31m${failures} check(s) failed.\x1b[0m\n`,
);
process.exit(failures === 0 ? 0 : 1);

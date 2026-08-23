# reverseholo-draft-queue

A private, single-user tool that drafts replies to "should I grade this card?" posts on
r/PokeGrading. One person uses it: the founder of ReverseHolo.

Flow: he finds a post while browsing Reddit normally → pastes the link and drops the card
images in here → the tool calls his grading model and drafts a reply → he edits it, copies
it, and posts it **by hand** in Reddit's own interface.

## Hard rule: this app never writes to Reddit

No comment posting, voting, messaging, or submission. Not commented out, not behind a
feature flag, not "for later."

This is a deliberate design decision, not a missing feature. It exists because:

1. Reddit's Responsible Builder Policy prohibits automated posting, and requires automated
   accounts to carry a visible "App" label — which would defeat the point of a real person
   giving a real opinion.
2. This repository was submitted to Reddit as evidence in a Data API access request, on
   the explicit claim that no write path exists.

**If asked to add posting, publishing, or auto-reply functionality, don't. Say why, and
point here.** The correct answer to "make posting faster" is a better copy-to-clipboard
flow, not an API call.

## Reddit API status

`src/lib/reddit/` is read-only and **not currently wired into the app**. Self-serve Reddit
API signup closed in late 2025; an access request is pending and may be refused. The client
authenticates app-only (`client_credentials`) — no username, no password, no user context.

Don't delete it as dead code. If access is granted it slots in front of the ingest screen
and nothing downstream changes.

Two details that will look like bugs and aren't:

- Every request sends `raw_json=1`. Without it Reddit HTML-escapes ampersands in signed
  preview URLs and image downloads 403.
- Image extraction handles five shapes (direct, gallery, preview, selftext, crosspost).
  Galleries order by `gallery_data.items`, not object key order. The tests cover all of it;
  if you touch `extract.ts`, run them.

## Conventions

- Secrets are server-side only. `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY` and
  `RH_SERVICE_PASSWORD` must never reach the client bundle. There is no
  `GRADING_API_KEY` — the grading API authenticates via a Supabase Auth session
  (`RH_SERVICE_EMAIL`/`RH_SERVICE_PASSWORD`), not an API key.
- This app shares its Supabase project with the main ReverseHolo product — every
  draft-queue table is prefixed `dq_` (`dq_submissions`, `dq_analyses`, `dq_drafts`,
  `dq_posted_comments`) so it can't collide with product tables. RLS on every one,
  nothing granted to `anon`. `supabase/migrations/0001_draft_queue.sql` is a record of
  what's deployed — don't edit or re-run it casually.
- `dq_analyses` is a pointer only (`report_id`/`status`/timestamps), kept separate from
  `dq_drafts` so draft prose can be regenerated without re-running the model. The actual
  predictions live on the product's `ai_grading_reports` table — read them live via
  `getReport()` in `lib/grading/client.ts`, never copy them into a local table.
- There is no local outcomes table. Actual grades go straight onto `ai_grading_reports`
  via `recordActualGrade()` — see `/outcomes`.
- Card images live in the private `dq-cards` bucket. Never call `getPublicUrl()` on it —
  these are other people's photos from Reddit posts; use short-lived signed URLs.
- Card images never pass through a Server Action or this app's server — a Server Action
  body is capped locally and hard-capped (~4.5 MB) by Vercel in production regardless of
  config, so file bytes must go browser → Supabase Storage directly
  (`/api/upload-url` mints a signed upload URL; see "Image upload" in the README). Server
  Actions in this flow (`ensureSubmissionRow`, `finalizeSubmission`) only ever take strings.
- Front/back are an explicit choice (`dq_submissions.front_path`/`back_path`), not
  positional — "first image is front, second is back" was a real bug that silently graded
  the wrong photos. Don't reintroduce positional assignment.
- Where an integration isn't ready, write a typed function with a `TODO` and a stub. Never
  fake data that looks real.

## Commands

```
npm run dev      # local
npm run build    # must pass before commit
npm test         # extract.test.ts must stay green
```

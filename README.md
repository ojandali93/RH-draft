# reverseholo-draft-queue

An internal tool, for one person, that helps the founder of ReverseHolo write
better replies to "should I grade this card?" posts on r/PokeGrading.

## What this does

The founder browses Reddit the way he always has. When he finds a post worth
replying to, he comes here, pastes the post's URL, drops in the card images,
and adds an optional note. The tool sends those images to ReverseHolo's own
grading model, gets back a predicted grade with subgrades, and asks Claude to
draft a reply grounded in that specific analysis. He reads the draft, edits
it if he wants, copies it, and posts it himself in Reddit's own comment box.

Once a card actually comes back from grading, he can log the real grade on
`/outcomes` — that writes into the product's own calibration table
(`ai_grading_reports`), the same dataset the ReverseHolo backend uses to
check its own predictions. There's no separate local record of outcomes.

Nothing in this repo posts a comment, casts a vote, sends a message, or
submits anything to Reddit. That's covered in detail below because it's the
one property of this codebase that matters most.

## Reddit interaction

**This application is read-only with respect to Reddit, and currently does
not call the Reddit API at all.**

- There is no code path anywhere in this repo that posts a comment, votes,
  sends a private message, or submits a post to Reddit. Not behind a flag,
  not commented out — it does not exist.
- The founder finds posts by browsing Reddit normally, in his own browser,
  outside this app. He pastes the URL in by hand on `/submit`.
- Every comment that ends up on Reddit is typed and posted by a human,
  directly in Reddit's own web or app interface. This tool's only output is
  text sitting in a `<textarea>` with a "copy to clipboard" button
  (`src/components/DraftEditor.tsx`) — copying writes to the OS clipboard
  and nothing else.
- `src/lib/reddit/client.ts` is a **read-only** Reddit API client —
  authenticated app-only (`client_credentials`, no username or password),
  exposing exactly one method, `getNewPosts(subreddit, { limit })`. It is
  **not currently imported by any page or route in this app.** It exists to
  demonstrate the shape of the read-only integration this project would use
  if Data API access is granted, so that the design can be reviewed before
  any request is actually made against Reddit's servers.
- If access is granted, the intended use is polling a single subreddit
  (r/PokeGrading) for new posts so the founder can see them queued here
  instead of having to check Reddit himself — roughly one poll every 15
  minutes, or **~96 requests/day**, against Reddit's 100 QPM (queries per
  minute) limit for OAuth apps. That is comfortably inside the limit with
  enormous headroom; there is no scraping, no per-user lookups, and no
  polling of anything beyond the one subreddit's `/new` listing.
- Even once wired up, that polling would only ever populate the `/submit`
  flow with candidates for the founder to look at — it would not change who
  decides whether/how to reply, or automate posting in any way.

If you are reviewing this repository as part of a Data API access request:
the absence of write code is not an oversight to be added later, it's the
design. See `src/lib/reddit/client.ts` and `src/lib/reddit/extract.ts` for
the full read surface, and `src/lib/reddit/extract.test.ts` for coverage of
how it handles Reddit's various image-post shapes.

## Architecture

- **Next.js 15** (App Router, TypeScript, `src/` directory), **Tailwind CSS
  v4** for styling.
- **Supabase** (Postgres + Storage) — **the same project the main
  ReverseHolo product uses**, not a project of its own. Two reasons: the
  grading service user has to authenticate against the same auth server the
  ReverseHolo API validates tokens with, and outcome tracking writes
  directly into the product's `ai_grading_reports` table. Because the
  project is shared, every draft-queue table is prefixed `dq_` so it can't
  collide with product tables. RLS is enabled on every `dq_*` table with no
  grants to `anon` — all reads/writes go through the server using the
  service role key. See `supabase/migrations/0001_draft_queue.sql`, which
  is a record of what's deployed, not something this app runs itself.
- **ReverseHolo's own grading API** (`src/lib/grading/client.ts`) — auth is
  a Supabase Auth session for a dedicated service user, not an API key.
  Analysis is asynchronous: `POST /grading/ai-analyze` returns a `reportId`
  immediately and the backend grades the card in the background for
  30–120 seconds, so this app never blocks a request on it — see "How
  grading actually runs" below.
- **Anthropic SDK** (`@anthropic-ai/sdk`) drafts reply text once a report
  finishes, per the policy in `src/lib/drafting/prompt.ts`.
- **Vitest** for tests.

### Folder map

```
src/
  middleware.ts               auth gate — every route/API except /login, /auth/callback, /api/health
  app/
    layout.tsx                 shell; nav chrome lives in components/NavHeader.tsx
    page.tsx                   redirects to /queue
    login/page.tsx             single-address magic-link sign-in
    login/actions.ts           sendMagicLink() — checks ALLOWED_EMAIL, never signs up a new user
    auth/callback/route.ts      exchanges the magic-link code for a session
    queue/page.tsx              submissions awaiting review
    submit/page.tsx             paste a URL, drop images (uploaded client-side, see "Image upload" below), pick front/back, optional note
    submit/actions.ts           server actions: ensureSubmissionRow() (fires on first upload) + finalizeSubmission() (strings only)
    review/[id]/page.tsx        one submission: analysis (polls while processing), draft, edit, copy, mark posted
    review/[id]/ReviewClient.tsx  progress state, stranded-analysis retry, image zoom, backoff polling
    review/[id]/actions.ts      server actions for edit/copy/posted/skip status updates
    outcomes/page.tsx           posted comments whose report has no actual grade recorded yet
    outcomes/actions.ts         server action: records the actual grade via recordActualGrade()
    error.tsx                   app-wide fallback for anything that throws outside a route handler
    api/
      health/route.ts           GET: verifies Supabase connectivity — the one unauthenticated route
      analyze/route.ts          POST: kicks off grading (async — returns immediately with a reportId)
      draft/route.ts            POST: completed report -> Claude -> dq_drafts
      upload-url/route.ts       POST: mints a signed Supabase Storage upload URL/token
  components/
    NavHeader.tsx             top nav (Queue / Submit / Outcomes), hidden on /login
    ImageDropzone.tsx         drag/drop, client-side resize + direct-to-Storage upload, explicit front/back picker
    GradeBadge.tsx            predicted grade + subgrade bars, colored by grade band
    SubgradeBar.tsx           one labelled meter (centering/corners/edges/surface)
    StatusPill.tsx            the one status-pill shape, semantic color, used everywhere
    Age.tsx                   live "how long ago" counter for the queue grid
    DraftEditor.tsx           textarea + copy-to-clipboard (never posts)
    GuardrailBanner.tsx       today's usage vs. the limits below — quiet until near a limit
  lib/
    supabase/client.ts       browser client (anon key; RLS blocks table access, but authorizes signed Storage uploads)
    supabase/server.ts       server client + service-role client
    grading/client.ts        ReverseHolo's own grading API — auth, async analyze, report reads, outcome writes, GradingApiError (carries the real HTTP status, incl. 429)
    apiError.ts              shared { error, detail? } response + server-side logging for every /api/* route
    gradeBand.ts             grade -> gem/strong/fair/weak, shared by GradeBadge and SubgradeBar
    drafting/prompt.ts       the comment-writing policy given to Claude
    drafting/generate.ts     the Claude call
    guardrails.ts            calls dq_usage_today() rather than counting in TypeScript
    images/prepare.ts        browser-side resize/compress before upload (EXIF-safe)
    reddit/client.ts         READ-ONLY Reddit client — not wired into the app yet
    reddit/extract.ts        image URL extraction from Reddit post JSON
    reddit/extract.test.ts   fixtures covering all five image-post shapes
  types/index.ts
supabase/
  migrations/0001_draft_queue.sql          record of the deployed schema — do not edit or re-run casually
  migrations/0002_front_back_selection.sql  adds dq_submissions.front_path / back_path
```

## Image upload

Card photos never pass through a Server Action or this app's own server —
only through the browser straight to Supabase Storage. A Server Action's
request body is capped (locally by config, and by a hard ~4.5 MB limit on
Vercel in production regardless of config), so posting file bytes through
one works locally and breaks on deploy the moment someone drops a real
photo in.

The flow, all client-side except the one signed-URL request:

1. `prepareImage()` (`lib/images/prepare.ts`) resizes to a 2000px longest
   edge and re-encodes as JPEG at quality 0.85 — phone photos are commonly
   4000x3000 and 3-5 MB, and every byte downstream gets paid for three
   times (upload, +33% for base64, then the POST to the grading API), so
   shrinking here is the only place it's free. Uses
   `createImageBitmap(file, { imageOrientation: "from-image" })`, which
   bakes in EXIF rotation — skip that option and every iPhone portrait
   shot arrives sideways, with the grading model reading the wrong edges
   as top and bottom.
2. `ImageDropzone` requests a signed upload URL from `/api/upload-url`
   (which uses the service role key server-side — that key never reaches
   the browser) and `uploadToSignedUrl()`s the prepared file straight into
   `dq-cards`. Up to 3 uploads run concurrently.
3. The moment the *first* upload finishes, `ensureSubmissionRow()` creates
   a minimal `dq_submissions` row (`status: 'new'`) — before that, images
   would be landing in Storage with no database row pointing at them, so
   an abandoned page would leave orphaned objects. A partial row is easy
   to spot and delete later; an orphaned Storage object is not.
4. Saving the form calls `finalizeSubmission()` with the Reddit URL, note,
   and the list of already-uploaded paths — strings only, so the request
   body stays a few hundred bytes no matter how many photos were added.

**Front and back are chosen explicitly, not positionally.** Each thumbnail
gets its own Front/Back control; only those two images are sent to the
grading model (`dq_submissions.front_path` / `back_path`), and Submit stays
disabled until both are picked. Positional assignment ("first image is
front, second is back") turned out to be wrong in practice — a real upload
was nine photos where the true front/back were 8th and 4th, silently
sending two corner close-ups to the grading API for a confident, meaningless
grade. The picker defaults to the first two uploaded images so the common
case stays fast, but the choice is visible and overridable rather than
invisible and assumed.

## How grading actually runs

`dq_analyses` does **not** store predictions — it stores a pointer:
`report_id`, `status`, and timestamps. The actual grade, subgrades, issues,
strengths, and recommendation all live on `ai_grading_reports` in the
product schema, and are read live via `getReport(reportId)` — never copied
into a local table, so there's exactly one copy of the model's output to
ever be wrong about.

The flow:

1. `/api/analyze` downloads `dq_submissions.front_path` and `back_path`
   from `dq-cards`, calls `startAnalysis()`, and immediately stores
   `{ report_id, status: "processing" }` in `dq_analyses`. It does **not**
   wait for grading to finish — Gemini takes 30–120 seconds, and awaiting
   that inside a serverless handler risks a timeout.
2. `/review/[id]` calls `getReport(report_id)` on every load. While the
   report is still processing, `ReviewClient` polls (re-fetches the page)
   every 5 seconds until it flips to `completed` or `failed`.
3. Once `completed`, `/api/draft` reads the report, converts it to plain
   facts (`toDraftFacts()`), and asks Claude to write a reply grounded in
   exactly those facts — nothing invented beyond what the model actually
   said.

## Guardrails

Enforced server-side via `dq_usage_today()`, a Postgres function in
`supabase/migrations/0001_draft_queue.sql`, called from
`src/lib/guardrails.ts` and surfaced in `GuardrailBanner` on `/queue`.
Counting happens in SQL against `dq_posted_comments`/`dq_drafts` directly, so
the limit can't drift from what TypeScript thinks happened. These are soft
limits the founder sees before he decides to post — nothing here blocks an
API call, because there's no Reddit API call to block:

- At most 3 comments posted per day.
- No more than 1 of the last 4 posted comments mentioning ReverseHolo.
- A 14-day cooldown before replying to the same Reddit author twice (checked
  directly against `dq_posted_comments` / `dq_submissions`).

## Storage

Card images live in **`dq-cards`**, a private Supabase Storage bucket —
these are other people's photos pulled from Reddit posts, and publishing
them would break the read-only commitment made in the Reddit API
application. Nothing in this app calls `getPublicUrl()` on it — uploads use
short-lived signed *upload* URLs (`createSignedUploadUrl`, see "Image
upload" above) and reads use short-lived signed *download* URLs
(`createSignedUrl`, 5-minute TTL, e.g. the thumbnails on `/review/[id]`).

## Database

See `supabase/migrations/` for the full deployed schema: `0001_draft_queue.sql`
(`dq_submissions`, `dq_analyses`, `dq_drafts`, `dq_posted_comments`, the
`dq_usage_today()` guardrail function, and the private `dq-cards` bucket) and
`0002_front_back_selection.sql` (`dq_submissions.front_path` / `back_path`).
These files are a **record of what's already applied to the shared
ReverseHolo Supabase project** — don't edit them or re-run them as part of
normal development; if the schema needs to change, that happens as a new
migration reviewed the same way the originals were.

There is deliberately no local outcomes table. Actual grades are recorded
straight onto `ai_grading_reports` (`actual_grade`, `actual_company`,
`actual_cert`, `actual_recorded_at`) via `recordActualGrade()`, which calls
`PATCH /api/v1/grading/ai-reports/:id/actual` on the ReverseHolo backend —
see `/outcomes`.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in:

   | Variable | Notes |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | The **ReverseHolo** project's URL — this app has no Supabase project of its own |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Anon key (RLS blocks `dq_*` table access with this alone) |
   | `SUPABASE_SERVICE_ROLE_KEY` | Server-only. Never expose to the browser. |
   | `GRADING_API_URL` | ReverseHolo backend, including `/api/v1` |
   | `RH_SERVICE_EMAIL` / `RH_SERVICE_PASSWORD` | A dedicated service user in Supabase Auth. There is no API-key path — the app signs in as this user. It needs an active subscription row granting the `ai_grading` feature (see migration section 5) — **not** `admin`. |
   | `ANTHROPIC_API_KEY` | Used by `lib/drafting/generate.ts` |
   | `ALLOWED_EMAIL` | The one address allowed to sign in on `/login` (see "Authentication" below) |
   | `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` / `REDDIT_USER_AGENT` | Pending Data API approval — unused today, see above |

3. `0001_draft_queue.sql` is already applied to the shared project.
   **`0002_front_back_selection.sql` needs to be run once** (Supabase
   dashboard -> SQL Editor -> paste and run) before front/back selection on
   `/submit` will work — it just adds two nullable columns, safe to run
   even if you're not sure whether it's applied yet. If you're
   bootstrapping a fresh environment, run both, in order.
4. `npm run dev` — app runs at `http://localhost:3000`.

## Testing

```bash
npm test
```

Runs Vitest against `src/**/*.test.ts`. Coverage today is
`src/lib/reddit/extract.test.ts` (all five Reddit image-post shapes, gallery
ordering, invalid gallery items, direct-vs-preview dedupe, crosspost
recursion safety, text-only posts) and `src/lib/reddit/client.test.ts`
(app-only auth, `raw_json=1` on every request, token caching).

## Authentication

Once this is deployed anywhere off localhost, the hostname alone would
otherwise be enough to reach the grading API, spend the Anthropic key, and
read every submission — there's no other gate. `src/middleware.ts` protects
every route and every `/api/*` handler except `/api/health` (Render's health
check carries no session) and the sign-in flow itself (`/login`,
`/auth/callback`); an unauthenticated request gets redirected to `/login`
(or a `401 { error }` for an API call), never data.

Sign-in is a magic link, not a password — there's nothing to set, forget, or
reset, and it keeps this a single-user tool rather than the start of a real
account system:

1. `/login` posts to `sendMagicLink()` (`src/app/login/actions.ts`), which
   rejects any address that doesn't case-insensitively match `ALLOWED_EMAIL`
   **before** ever calling Supabase — no other address is ever emailed
   anything by this app.
2. It then calls `supabase.auth.signInWithOtp()` with `shouldCreateUser:
   false`. That means the one Auth user has to already exist — create it
   once, by hand, in the Supabase dashboard (Authentication → Users → Add
   user) with exactly the `ALLOWED_EMAIL` address, the same way the
   `RH_SERVICE_EMAIL` service user is created. This app can never sign up a
   new user.
3. `/auth/callback` exchanges the emailed code for a session. `middleware.ts`
   then re-checks the signed-in user's email against `ALLOWED_EMAIL` on
   **every** request, regardless of how the session was established — so a
   stale or unexpected session for some other Auth user in the same project
   (e.g. the service user) is still refused.

`ALLOWED_EMAIL` is a different address from `RH_SERVICE_EMAIL` /
`RH_SERVICE_PASSWORD` on purpose: the service user authenticates *this app*
to the grading API; `ALLOWED_EMAIL` authenticates *a person* to this app.

## Reliability

- **Stranded analyses.** `POST /grading/ai-analyze` replies immediately and
  grades in a background job on the ReverseHolo backend. If that instance
  restarts mid-analysis, nothing is ever written past `processing` — there's
  no error to catch, just silence. `src/app/review/[id]/page.tsx` treats any
  `dq_analyses` row still `processing` more than 5 minutes after
  `requested_at` as stranded: the review screen shows it as failed, with a
  Retry that starts a **fresh** analysis (`POST /api/analyze` again — a new
  row, a new report). The original row is never deleted.
- **Polling.** `ReviewClient` polls every 3s for the first 30s, then backs
  off to every 10s, and stops entirely at the 5-minute mark rather than
  polling forever in an abandoned background tab — the server-side stranded
  check above takes over on the next real page load.
- **Errors.** Every `/api/*` route responds with `{ error, detail? }` via
  `src/lib/apiError.ts`, which also logs server-side with the route and
  whatever id (submission/analysis/report) it was handling — no bare 500s
  with nothing in the response or the log.
- **Rate limits.** The grading API's `writeLimiter` allows 200 requests per
  15 minutes. `GradingApiError` (`lib/grading/client.ts`) carries the real
  upstream status, so a 429 reaches the review screen as "the grading API's
  rate limit was hit, wait a few minutes" — not a generic failure.

## Deploying to Render

`render.yaml` defines one Node web service: `npm ci && npm run build` to
build, `npm run start` to run, health-checked at `/api/health` (which
verifies Supabase connectivity, not just process liveness). Node version is
pinned via `.node-version` / the `engines.node` field in `package.json`.

1. **Run the migrations first**, against the shared ReverseHolo Supabase
   project, if they haven't been already — see "Database" below.
   `0002_front_back_selection.sql` in particular; the app won't work
   without it.
2. **Create the two Supabase Auth users by hand**, if they don't exist yet:
   the grading service user (`RH_SERVICE_EMAIL` / `RH_SERVICE_PASSWORD`,
   granted the `ai_grading` feature — see migration section 5) and the
   founder's own sign-in user (exactly `ALLOWED_EMAIL`, no password needed
   since sign-in is magic-link only).
3. **New Blueprint** in the Render dashboard, pointing at this repo —
   Render reads `render.yaml` and creates the web service.
4. **Set every env var** the blueprint lists (`sync: false` means Render
   expects you to fill it in, not that it has a default):
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `GRADING_API_URL`, `RH_SERVICE_EMAIL`,
   `RH_SERVICE_PASSWORD`, `ANTHROPIC_API_KEY`, `ALLOWED_EMAIL`.
5. **Deploy.** Confirm `/api/health` returns `{ "status": "ok" }`, then load
   the root URL — it should redirect to `/login`, not show data.

## What's stubbed

- **`src/lib/reddit/client.ts` and `src/lib/reddit/extract.ts`** — fully
  implemented and tested, but **not imported anywhere in the app**. Pending
  Reddit Data API access; see "Reddit interaction" above.

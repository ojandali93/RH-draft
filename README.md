# reverseholo-draft-queue

An internal tool, for one person, that helps the founder of ReverseHolo write
better replies to "should I grade this card?" posts on r/PokeGrading.

## What this does

The founder browses Reddit the way he always has. When he finds a post worth
replying to, he comes here, pastes the post's URL, drops in the card images,
and adds an optional note. The tool sends those images to his own
card-grading model, gets back a predicted grade with subgrades, and asks
Claude to draft a reply grounded in that specific analysis. He reads the
draft, edits it if he wants, copies it, and posts it himself in Reddit's own
comment box. The tool never sees the aftermath unless he comes back later
and logs what actually happened — a ground-truth grade once the card comes
back from grading — which is the `outcomes` table, kept only so the model's
predictions can be checked against reality over time.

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
- **Supabase** (Postgres + Storage) for persistence. Row Level Security is
  enabled on every table with no grants to `anon` — all reads/writes go
  through the server using the service role key, since this is a
  single-user tool with no public client-side table access. See
  `supabase/migrations/0001_initial.sql`.
- **Anthropic SDK** (`@anthropic-ai/sdk`) drafts reply text from the
  grading model's output, per the policy in `src/lib/drafting/prompt.ts`.
- **Vitest** for tests.

### Folder map

```
src/
  app/
    layout.tsx               top nav (Queue / Submit / Outcomes)
    page.tsx                 redirects to /queue
    queue/page.tsx           submissions awaiting review
    submit/page.tsx          paste a URL, drop images, optional note
    submit/actions.ts        server action: creates the submission row + uploads images
    review/[id]/page.tsx     one submission: analysis, draft, edit, copy, mark posted
    review/[id]/actions.ts   server actions for edit/copy/posted/skip status updates
    outcomes/page.tsx        posted comments with no ground-truth grade logged yet
    api/
      analyze/route.ts       POST: submission's images -> grading model -> card_analyses
      draft/route.ts         POST: analysis -> Claude -> drafts
  components/
    ImageDropzone.tsx        drag/drop + picker for card images
    GradeBadge.tsx           predicted grade + subgrade breakdown
    DraftEditor.tsx          textarea + copy-to-clipboard (never posts)
    GuardrailBanner.tsx      today's usage vs. the limits below
  lib/
    supabase/client.ts       browser client (anon key; RLS blocks table access)
    supabase/server.ts       server client + service-role client
    grading/client.ts        calls GRADING_API_URL — stubbed, see below
    drafting/prompt.ts       the comment-writing policy given to Claude
    drafting/generate.ts     the Claude call
    guardrails.ts            daily/ratio/cooldown limit checks
    reddit/client.ts         READ-ONLY Reddit client — not wired into the app yet
    reddit/extract.ts        image URL extraction from Reddit post JSON
    reddit/extract.test.ts   fixtures covering all five image-post shapes
  types/index.ts
supabase/
  migrations/0001_initial.sql
```

## Guardrails

Enforced server-side in `src/lib/guardrails.ts`, surfaced in
`GuardrailBanner` on `/queue`. These are soft limits the founder sees before
he decides to post — nothing here blocks an API call, because there's no
Reddit API call to block:

- At most 3 drafts marked "copied" per day.
- No more than 1 in 4 posted comments mentioning ReverseHolo.
- A 14-day cooldown before replying to the same Reddit author twice.

## Database

See `supabase/migrations/0001_initial.sql` for the full schema:
`submissions`, `card_analyses`, `drafts`, `posted_comments`, `outcomes`, plus
a private Storage bucket named `cards`. Analyses and drafts are kept as
separate tables on purpose — draft prose can be regenerated from an existing
analysis without re-running the grading model, and later a new
`model_version` can be compared against the same historical submissions.

RLS is on for every table with no `anon`/`authenticated` grants; the app
talks to Postgres exclusively through the service-role client in
`lib/supabase/server.ts`.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in:

   | Variable | Notes |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Your Supabase project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Anon key (RLS blocks table access with this alone) |
   | `SUPABASE_SERVICE_ROLE_KEY` | Server-only. Never expose to the browser. |
   | `ANTHROPIC_API_KEY` | Used by `lib/drafting/generate.ts` |
   | `GRADING_API_URL` / `GRADING_API_KEY` | The founder's own grading model endpoint |
   | `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` / `REDDIT_USER_AGENT` | Pending Data API approval — unused today, see below |

3. Run the migration against your Supabase project (`supabase/migrations/0001_initial.sql`), via the Supabase CLI or the SQL editor in the dashboard.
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

## What's stubbed

- **`src/lib/grading/client.ts`** — `gradeCard()` throws with a clear `TODO`
  instead of returning fake data. The founder's grading model is a separate,
  pre-existing service; this function is typed against its expected
  contract but isn't implemented until that HTTP contract is finalized.
  `/api/analyze` surfaces the resulting error as a 501 rather than silently
  succeeding.
- **`src/lib/reddit/client.ts` and `src/lib/reddit/extract.ts`** — fully
  implemented and tested, but **not imported anywhere in the app**. Pending
  Reddit Data API access; see "Reddit interaction" above.
- Auth: this is a single-user tool with no login flow yet. `lib/supabase/server.ts`
  includes a cookie-aware `createServerSupabaseClient()` for when a real
  session is added later; today every route uses the service-role client
  directly.

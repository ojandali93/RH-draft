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
  `GRADING_API_KEY` must never reach the client bundle.
- RLS on every table, nothing granted to `anon`.
- Guardrails in `src/lib/guardrails.ts` are enforced server-side, not just displayed.
  They're limits on human behaviour that stop working if they're advisory.
- Keep `card_analyses` and `drafts` separate — draft prose gets regenerated without
  re-running the model.
- Where an integration isn't ready, write a typed function with a `TODO` and a stub. Never
  fake data that looks real.

## Commands

```
npm run dev      # local
npm run build    # must pass before commit
npm test         # extract.test.ts must stay green
```

-- reverseholo-draft-queue: initial schema
--
-- Single-user internal tool. Row Level Security is enabled on every table
-- and no privileges are granted to `anon`. All access happens through the
-- server (service role key), never directly from the browser against
-- these tables. This is deliberate: there is exactly one user, and the
-- app's own server-side auth/session gating is the access control layer,
-- not Postgres roles per end-user.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- submissions: one row per Reddit post the founder decided to look at.
-- Created by hand from the /submit page — never by anything crawling
-- Reddit automatically.
-- ---------------------------------------------------------------------
create table if not exists submissions (
  id uuid primary key default gen_random_uuid(),
  reddit_url text not null,
  title text,
  author text,
  note text,
  image_paths jsonb not null default '[]',
  status text not null default 'new'
    check (status in ('new', 'analyzed', 'drafted', 'posted', 'skipped')),
  created_at timestamptz not null default now()
);

comment on table submissions is
  'A post the founder manually pasted into the tool. No automated ingestion.';

-- ---------------------------------------------------------------------
-- card_analyses: output of the grading model for a submission's images.
-- Kept separate from drafts so the model can be re-run, or draft prose
-- regenerated, without conflating the two.
-- ---------------------------------------------------------------------
create table if not exists card_analyses (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions (id) on delete cascade,
  model_version text not null,
  predicted_grade numeric(3, 1),
  subgrades jsonb not null default '{}',
  confidence numeric(3, 2),
  raw_response jsonb,
  created_at timestamptz not null default now()
);

comment on table card_analyses is
  'Grading-model output for a submission. One submission may have several, e.g. after a model_version upgrade.';
comment on column card_analyses.subgrades is
  'Expected shape: {centering, corners, edges, surface}, each 0-10.';

-- ---------------------------------------------------------------------
-- drafts: Claude-generated reply text for a given analysis. Never sent
-- anywhere by this app -- see README "Reddit interaction" section.
-- ---------------------------------------------------------------------
create table if not exists drafts (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions (id) on delete cascade,
  analysis_id uuid not null references card_analyses (id) on delete cascade,
  body text not null,
  edited_body text,
  mentions_product boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'copied', 'posted', 'rejected')),
  created_at timestamptz not null default now()
);

comment on table drafts is
  'Suggested reply text. Copied and pasted into Reddit by hand -- this app never posts it.';

-- ---------------------------------------------------------------------
-- posted_comments: a record the founder fills in (or the review page
-- writes) *after* he has manually posted a comment on Reddit, purely
-- for his own tracking. Not written to by any Reddit API call.
-- ---------------------------------------------------------------------
create table if not exists posted_comments (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions (id) on delete cascade,
  draft_id uuid not null references drafts (id) on delete cascade,
  body_final text not null,
  posted_at timestamptz not null default now(),
  permalink text,
  still_visible boolean
);

comment on table posted_comments is
  'Log of what was actually posted, entered manually after posting by hand on reddit.com.';

-- ---------------------------------------------------------------------
-- outcomes: later ground-truth (the card actually came back graded)
-- used to check the model's predictions, entered manually.
-- ---------------------------------------------------------------------
create table if not exists outcomes (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions (id) on delete cascade,
  reported_grade numeric(3, 1),
  grading_company text,
  source_note text,
  found_at timestamptz not null default now()
);

comment on table outcomes is
  'Ground-truth grade reported later (e.g. in a follow-up comment), logged manually for model evaluation.';

-- ---------------------------------------------------------------------
-- Indexes for the queries the app actually makes.
-- ---------------------------------------------------------------------
create index if not exists idx_submissions_status on submissions (status);
create index if not exists idx_card_analyses_submission_id on card_analyses (submission_id);
create index if not exists idx_drafts_submission_id on drafts (submission_id);
create index if not exists idx_drafts_status on drafts (status);
create index if not exists idx_posted_comments_submission_id on posted_comments (submission_id);
create index if not exists idx_outcomes_submission_id on outcomes (submission_id);

-- ---------------------------------------------------------------------
-- Row Level Security: enabled on every table, no grants to anon/authenticated.
-- The server talks to Postgres with the service role key, which bypasses
-- RLS by design in Supabase. This is a single-user tool with no public
-- client-side table access, so RLS here exists as a hard backstop against
-- the anon/public key ever being able to read or write, not as a
-- multi-tenant policy layer.
-- ---------------------------------------------------------------------
alter table submissions enable row level security;
alter table card_analyses enable row level security;
alter table drafts enable row level security;
alter table posted_comments enable row level security;
alter table outcomes enable row level security;

revoke all on submissions from anon, authenticated;
revoke all on card_analyses from anon, authenticated;
revoke all on drafts from anon, authenticated;
revoke all on posted_comments from anon, authenticated;
revoke all on outcomes from anon, authenticated;

-- No policies are created for anon/authenticated on purpose: with RLS
-- enabled and zero policies, every role except the service role (which
-- bypasses RLS) is denied by default.

-- ---------------------------------------------------------------------
-- Storage: private bucket for card images uploaded from /submit.
-- Not public; access goes through the server using the service role key
-- (e.g. signed URLs), never a public bucket URL.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('cards', 'cards', false)
on conflict (id) do nothing;

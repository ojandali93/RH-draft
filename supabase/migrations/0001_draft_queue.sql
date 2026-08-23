-- ============================================================================
-- Draft Queue — schema, storage, and service account
-- Run this in the ReverseHolo Supabase project's SQL editor.
--
-- Everything is prefixed dq_ so it's obviously separate from product tables.
-- Nothing here is reachable by anon or authenticated roles — the draft queue
-- talks to Postgres with the service role key from server-side code only.
-- ============================================================================


-- ─── 1. Tables ──────────────────────────────────────────────────────────────

create table if not exists dq_submissions (
  id            uuid primary key default gen_random_uuid(),
  reddit_url    text not null,
  title         text,
  author        text,             -- reddit username of the OP
  note          text,             -- your own note when you save it
  card_name     text,             -- passed through to the grading API
  set_name      text,
  image_paths   jsonb not null default '[]',   -- paths in the dq-cards bucket
  status        text not null default 'new',
  skip_reason   text,
  created_at    timestamptz not null default now(),
  constraint dq_submissions_status_check check (
    status in ('new','analyzing','analyzed','drafted','posted','skipped')
  ),
  constraint dq_submissions_url_unique unique (reddit_url)
);

comment on table dq_submissions is
  'Reddit posts you chose to respond to. Rows are created by hand — nothing polls Reddit.';


-- The grading report lives in ai_grading_reports (the product table). We only
-- store the pointer, so predictions and actual grades stay in one dataset.
create table if not exists dq_analyses (
  id                uuid primary key default gen_random_uuid(),
  submission_id     uuid not null references dq_submissions(id) on delete cascade,
  report_id         uuid not null,   -- FK-by-convention to ai_grading_reports.id
  status            text not null default 'processing',
  requested_at      timestamptz not null default now(),
  completed_at      timestamptz,
  constraint dq_analyses_status_check check (
    status in ('processing','completed','failed')
  )
);

create index if not exists dq_analyses_submission_idx on dq_analyses (submission_id);
create index if not exists dq_analyses_report_idx     on dq_analyses (report_id);

comment on column dq_analyses.report_id is
  'ai_grading_reports.id. Not a hard FK — that table is owned by the product API.';


create table if not exists dq_drafts (
  id                uuid primary key default gen_random_uuid(),
  submission_id     uuid not null references dq_submissions(id) on delete cascade,
  analysis_id       uuid references dq_analyses(id) on delete set null,
  body              text not null,          -- what the model wrote
  edited_body       text,                   -- what you changed it to
  mentions_product  boolean not null default false,
  status            text not null default 'pending',
  created_at        timestamptz not null default now(),
  constraint dq_drafts_status_check check (
    status in ('pending','copied','posted','rejected')
  )
);

create index if not exists dq_drafts_submission_idx on dq_drafts (submission_id);
create index if not exists dq_drafts_status_idx     on dq_drafts (status);


create table if not exists dq_posted_comments (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references dq_submissions(id) on delete cascade,
  draft_id      uuid references dq_drafts(id) on delete set null,
  body_final    text not null,
  permalink     text,
  posted_at     timestamptz not null default now(),
  visibility_checked_at timestamptz,
  still_visible boolean
);

create index if not exists dq_posted_submission_idx on dq_posted_comments (submission_id);
create index if not exists dq_posted_at_idx         on dq_posted_comments (posted_at desc);

comment on column dq_posted_comments.still_visible is
  'Set after checking the thread logged-out. False means the comment was spam-filtered.';


-- NOTE: there is deliberately no dq_outcomes table.
-- Actual grades are recorded against ai_grading_reports via
-- PATCH /api/v1/grading/ai-reports/:id/actual, so Reddit-sourced grades land in
-- the same calibration dataset as the product's.


-- ─── 2. Row level security ──────────────────────────────────────────────────
-- RLS on, zero policies. The service role bypasses RLS; every other role is
-- denied by default. That's the intent — this data is single-user and
-- server-side only.

alter table dq_submissions     enable row level security;
alter table dq_analyses        enable row level security;
alter table dq_drafts          enable row level security;
alter table dq_posted_comments enable row level security;

revoke all on dq_submissions, dq_analyses, dq_drafts, dq_posted_comments
  from anon, authenticated;


-- ─── 3. Storage ─────────────────────────────────────────────────────────────
-- Private bucket. Card images from Reddit posts must never be publicly
-- reachable — republishing other people's images is exactly what Reddit's
-- terms prohibit. Server-side code reads these with the service role or a
-- short-lived signed URL.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'dq-cards',
  'dq-cards',
  false,
  10485760,                                        -- 10 MB
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do nothing;

-- No storage policies. Same reasoning as above: service role only.


-- ─── 4. Guardrail helper ────────────────────────────────────────────────────
-- Used by src/lib/guardrails.ts. Keeping the counting in SQL means the limit
-- can't drift from what actually happened.

create or replace function dq_usage_today()
returns table (
  comments_today      bigint,
  mentions_last_four  bigint
)
language sql
stable
as $$
  select
    (select count(*) from dq_posted_comments
      where posted_at >= date_trunc('day', now())),
    (select count(*) from (
      select d.mentions_product
      from dq_drafts d
      join dq_posted_comments p on p.draft_id = d.id
      order by p.posted_at desc
      limit 4
    ) recent where recent.mentions_product);
$$;


-- ─── 5. Service account subscription ────────────────────────────────────────
-- Run AFTER creating the service user in the dashboard (see setup notes).
-- Replace the placeholder with that user's UUID.
--
-- This grants the 'ai_grading' feature without granting admin. Do NOT set
-- app_metadata.role = 'admin' on this user — that would unlock every
-- /api/v1/admin route to a credential living in a .env file.

-- insert into subscriptions (user_id, plan, status, platform, current_period_end)
-- values (
--   '00000000-0000-0000-0000-000000000000',   -- ← service user UUID
--   'pro',
--   'active',
--   'comp',
--   '2030-01-01T00:00:00Z'
-- );


-- ─── Verify ─────────────────────────────────────────────────────────────────

-- Expect 4 rows, rowsecurity = t on all of them.
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename like 'dq_%'
order by tablename;

-- Expect one row: dq-cards, public = f
select id, public from storage.buckets where id = 'dq-cards';

-- Expect 0 / 0 on a fresh install. Confirms the guardrail function runs.
select * from dq_usage_today();

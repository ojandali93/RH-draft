-- ============================================================================
-- Draft Queue — explicit front/back selection
-- Run this in the ReverseHolo Supabase project's SQL editor, after
-- 0001_draft_queue.sql. Record of what's deployed once applied — don't
-- edit or re-run casually after that.
--
-- Positional assignment (first image = front, second = back) turned out to
-- be wrong in practice: a real upload was nine photos where the first two
-- were corner close-ups and the actual front/back were 8th and 4th, which
-- silently sent two close-ups to the grading API. front_path/back_path let
-- the founder pick explicitly on /submit instead of relying on upload
-- order. See upload-fix-prompt.md.
-- ============================================================================

alter table dq_submissions
  add column if not exists front_path text,
  add column if not exists back_path text;

comment on column dq_submissions.front_path is
  'Storage path in dq-cards chosen as the FRONT image for grading. Explicit selection, not positional.';
comment on column dq_submissions.back_path is
  'Storage path in dq-cards chosen as the BACK image for grading. Explicit selection, not positional.';

-- ─── Verify ─────────────────────────────────────────────────────────────────

-- Expect two rows: front_path, back_path, both text/nullable.
select column_name, data_type, is_nullable
from information_schema.columns
where table_name = 'dq_submissions'
  and column_name in ('front_path', 'back_path')
order by column_name;

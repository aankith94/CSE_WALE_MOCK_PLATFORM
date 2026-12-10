-- Question reports (students flag a question) + marker for corrected answers. Run once in Supabase -> SQL Editor.
create table if not exists question_reports (
  id bigserial primary key,
  user_id uuid not null,
  test_id text not null,
  n int not null,
  reason text not null,            -- syllabus | wrong | unclear | format | other
  comment text default '',
  status text not null default 'new',   -- new | review | fixed | nochange
  admin_note text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, test_id, n)
);
create index if not exists question_reports_q on question_reports(test_id, n);
alter table question_reports enable row level security;
alter table questions add column if not exists fixed_at timestamptz;   -- set when the correct answer is changed
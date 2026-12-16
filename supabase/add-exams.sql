-- Multi-exam support. Safe to run more than once. Run in Supabase -> SQL Editor.
create table if not exists exams (
  id text primary key,                 -- slug, e.g. ssc-je, bhel, barc
  title text not null,                 -- full name shown on the site
  short text not null default '',      -- short name for buttons, e.g. "BHEL"
  blurb text not null default '',      -- one line: who it is for
  price_paise int not null default 9900,
  mrp_paise int not null default 19900,
  published boolean not null default false,   -- visible on the site
  soon boolean not null default false,        -- visible but shown as "Coming soon" (cannot be bought yet)
  image_url text not null default '',         -- banner picture for the card (optional)
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table exams enable row level security;

alter table exams add column if not exists soon boolean not null default false;
alter table exams add column if not exists image_url text not null default '';
alter table tests add column if not exists exam text not null default 'ssc-je';
alter table purchases add column if not exists exam text not null default 'ssc-je';
create index if not exists tests_exam_idx on tests(exam);
create index if not exists purchases_user_exam_idx on purchases(user_id, exam);

insert into exams (id, title, short, blurb, price_paise, mrp_paise, published, sort) values
 ('ssc-je', 'SSC JE / IMD Scientific Assistant (CSE)', 'SSC JE', 'Candidates preparing for the SSC JE, IMD Scientific Assistant post in Computer Science & Engineering.', 9900, 19900, true, 1),
 ('bhel',   'BHEL Engineer Trainee (CSE)', 'BHEL', 'Candidates preparing for the BHEL Engineer Trainee CBT in Computer Science & Engineering.', 9900, 19900, false, 2),
 ('barc',   'BARC Scientific Officer (CSE)', 'BARC', 'Candidates preparing for the BARC Scientific Officer exam in Computer Science & Engineering.', 9900, 19900, false, 3)
on conflict (id) do nothing;
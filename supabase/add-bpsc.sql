-- BPSC TRE support (5 options with E = skip, fractional negative marking, parts). Safe to run more than once.
-- Run in Supabase -> SQL Editor. Run supabase/add-exams.sql first if you have not already.
alter table tests add column if not exists pattern jsonb;                         -- marking rules for this test (null = the usual +3 / -1)
alter table attempts add column if not exists skipped int not null default 0;     -- questions marked E
alter table attempts alter column score type numeric(8,4);                        -- scores can now be fractions such as 98.6667

insert into exams (id, title, short, blurb, price_paise, mrp_paise, published, soon, sort) values
 ('bpsc-tre-cs', 'BPSC TRE 4.0 Computer Science (PGT, Class 11-12)', 'BPSC TRE', 'Candidates preparing for the Bihar BPSC Teacher Recruitment Exam (TRE 4.0), Computer Science, Class 11-12.', 14900, 24900, false, false, 4)
on conflict (id) do nothing;
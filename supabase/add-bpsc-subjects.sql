-- BPSC TRE with many subjects: one pass per subject, grouped under one BPSC TRE card. Safe to run more than once.
-- Run in Supabase -> SQL Editor, after add-exams.sql and add-bpsc.sql.
alter table exams add column if not exists grp text not null default '';     -- which family it belongs to ('bpsc-tre' or empty)
alter table exams add column if not exists level text not null default '';   -- '9-10' or '11-12' (only used inside a family)

-- the Computer Science exam made earlier becomes the Class 11-12 Computer Science subject
update exams set grp = 'bpsc-tre', level = '11-12', short = 'Computer Science',
  title = 'BPSC TRE 4.0 Computer Science (PGT, Class 11-12)' where id = 'bpsc-tre-cs';

insert into exams (id, title, short, blurb, price_paise, mrp_paise, published, soon, sort, grp, level) values
 ('bpsc-9-ss',    'BPSC TRE 4.0 Social Science (TGT, Class 9-10)', 'Social Science', 'Bihar BPSC TRE 4.0, Social Science, Class 9-10.', 14900, 24900, false, false, 10, 'bpsc-tre', '9-10'),
 ('bpsc-9-math',  'BPSC TRE 4.0 Mathematics (TGT, Class 9-10)',    'Mathematics',    'Bihar BPSC TRE 4.0, Mathematics, Class 9-10.',    14900, 24900, false, false, 11, 'bpsc-tre', '9-10'),
 ('bpsc-9-sci',   'BPSC TRE 4.0 Science (TGT, Class 9-10)',        'Science',        'Bihar BPSC TRE 4.0, Science, Class 9-10.',        14900, 24900, false, false, 12, 'bpsc-tre', '9-10'),
 ('bpsc-9-hindi', 'BPSC TRE 4.0 Hindi (TGT, Class 9-10)',          'Hindi',          'Bihar BPSC TRE 4.0, Hindi, Class 9-10.',          14900, 24900, false, false, 13, 'bpsc-tre', '9-10'),
 ('bpsc-9-eng',   'BPSC TRE 4.0 English (TGT, Class 9-10)',        'English',        'Bihar BPSC TRE 4.0, English, Class 9-10.',        14900, 24900, false, false, 14, 'bpsc-tre', '9-10'),
 ('bpsc-12-math', 'BPSC TRE 4.0 Mathematics (PGT, Class 11-12)',   'Mathematics',    'Bihar BPSC TRE 4.0, Mathematics, Class 11-12.',   14900, 24900, false, false, 21, 'bpsc-tre', '11-12'),
 ('bpsc-12-chem', 'BPSC TRE 4.0 Chemistry (PGT, Class 11-12)',     'Chemistry',      'Bihar BPSC TRE 4.0, Chemistry, Class 11-12.',     14900, 24900, false, false, 22, 'bpsc-tre', '11-12'),
 ('bpsc-12-phy',  'BPSC TRE 4.0 Physics (PGT, Class 11-12)',       'Physics',        'Bihar BPSC TRE 4.0, Physics, Class 11-12.',       14900, 24900, false, false, 23, 'bpsc-tre', '11-12'),
 ('bpsc-12-eng',  'BPSC TRE 4.0 English (PGT, Class 11-12)',       'English',        'Bihar BPSC TRE 4.0, English, Class 11-12.',       14900, 24900, false, false, 24, 'bpsc-tre', '11-12')
on conflict (id) do nothing;
update exams set sort = 20 where id = 'bpsc-tre-cs';
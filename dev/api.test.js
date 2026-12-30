// Backend tests against the mock database. Run: node dev/api.test.js
const assert = require('assert'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const { start } = require('./server');
const seed = JSON.parse(fs.readFileSync(__dirname + '/../seed/mock-test-1.json', 'utf8'));
let url, M, pass = 0;
const call = async (path, tok, body, method) => {
  const r = await fetch(url + '/api/' + path, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}), body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = t; } return { status: r.status, body: j };
};
const ok = (name, cond, extra) => { if (!cond) { console.log('FAIL', name, extra || ''); process.exitCode = 1; } else { pass++; console.log('ok  ', name); } };
const sign = (o, p) => crypto.createHmac('sha256', 'rzp_secret').update(o + '|' + p).digest('hex');
async function pay(tok) {
  const o = (await call('pay?action=order', tok, {})).body, pid = 'pay_' + Math.random().toString(36).slice(2);
  return call('pay?action=verify', tok, { razorpay_order_id: o.order_id, razorpay_payment_id: pid, razorpay_signature: sign(o.order_id, pid) });
}
// build a "state" like the browser does: shuffled order, answers by displayed index
function mkState(pickAns, shuffle) {
  const qs = seed.map(q => ({ n: q.n, ord: shuffle ? [1, 3, 0, 2] : [0, 1, 2, 3] }));
  return { v: 1, cur: 0, spent: 100, cfg: { order: 'mix', min: 120, name: 'x' }, q: qs.map(x => [x.n, x.ord]),
    S: qs.map(x => { const q = seed.find(s => s.n === x.n); const orig = pickAns(q); return { ans: orig == null ? null : x.ord.indexOf(orig), mark: false, bm: false, vis: true, t: 3, tag: '' }; }) };
}
(async () => {
  ({ url, mock: M } = await start());
  const owner = M.addUser('owner@example.com'), s1 = M.addUser('asha@gmail.com', { name: 'Asha Verma', mobile: '9876543210' }), s2 = M.addUser('bob@gmail.com', { full_name: 'Bob Kumar' }), s3 = M.addUser('c.d@gmail.com');

  ok('anonymous cannot start a test', (await call('test?action=start', null, { test_id: 'mock-1' })).status === 401);
  ok('student cannot use admin', (await call('admin?action=overview', s1)).status === 403);
  const bad = await call('admin?action=import', owner, { test: { id: 'mock-1', title: 'M' }, questions: [{ n: 1, s: 'x', q: 'q', o: ['a', 'b'], a: 9 }] });
  ok('import rejects bad questions with a clear message', bad.status === 400 && /exactly 4/.test(bad.body.error), JSON.stringify(bad.body));
  const imp = await call('admin?action=import', owner, { test: { id: 'mock-1', title: 'Mock Test 1', subtitle: 'CSE', duration_min: 120, published: true }, questions: seed });
  ok('admin imports 100 questions', imp.status === 200 && imp.body.questions === 100, JSON.stringify(imp.body));
  const chf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'seed', 'chapters', 'ch-em-sectional.json'), 'utf8'));
  ok('chapter test id must start with ch-', (await call('admin?action=import', owner, { test: Object.assign({}, chf.test, { id: 'mock-77', kind: 'chapter' }), questions: chf.questions })).status === 400);
  const chi = await call('admin?action=import', owner, { test: Object.assign({}, chf.test, { kind: 'chapter', published: true }), questions: chf.questions });
  ok('admin imports a chapter test (30 questions, 36 min)', chi.status === 200 && chi.body.questions === 30, JSON.stringify(chi.body));
  const chl = (await call('me')).body.tests.find(t => t.id === 'ch-em-sectional');
  ok('chapter test is listed with kind, group, minutes and marks', chl && chl.kind === 'chapter' && chl.grp === 'Engineering Mathematics' && chl.duration_min === 36 && chl.total_marks === 90, JSON.stringify(chl));
  ok('mock tests stay kind=mock', (await call('me')).body.tests.find(t => t.id === 'mock-1').kind === 'mock');
  ok('unpaid student blocked from a chapter test (402)', (await call('test?action=start', s1, { test_id: 'ch-em-sectional' })).status === 402);
  await call('admin?action=import', owner, { test: { id: 'mock-2', title: 'Mock Test 2', published: true, opens_at: new Date(Date.now() + 864e5).toISOString() }, questions: seed.slice(0, 5) });

  const pub = await call('me');
  ok('public test list works, no answers inside', pub.body.tests.length === 3 && !JSON.stringify(pub.body).includes('"sol"') && pub.body.tests[0].total_marks === 300, JSON.stringify(pub.body).slice(0, 200));
  const me1 = await call('me', s1);
  ok('profile created from sign-up name and mobile', me1.body.user.name === 'Asha Verma' && me1.body.user.mobile === '9876543210' && !me1.body.user.paid);
  ok('Google name is used', (await call('me', s2)).body.user.name === 'Bob Kumar');
  ok('name falls back to the email', (await call('me', s3)).body.user.name === 'C D');

  ok('unpaid student blocked (402)', (await call('test?action=start', s1, { test_id: 'mock-1' })).status === 402);
  const forged = await call('pay?action=verify', s1, { razorpay_order_id: 'order_x', razorpay_payment_id: 'pay_x', razorpay_signature: 'deadbeef' });
  ok('forged payment signature rejected', forged.status === 400);
  const o1 = (await call('pay?action=order', s1, {})).body;
  ok('order amount comes from the server (₹99)', o1.amount === 9900 && o1.key_id === 'rzp_test_key');
  const stolen = await call('pay?action=verify', s2, { razorpay_order_id: o1.order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sign(o1.order_id, 'pay_1') });
  ok("cannot claim someone else's order", stolen.status === 404);
  ok('still unpaid after forged attempts', (await call('me', s1)).body.user.paid === false);
  ok('real payment unlocks', (await call('pay?action=verify', s1, { razorpay_order_id: o1.order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sign(o1.order_id, 'pay_1') })).body.ok === true && (await call('me', s1)).body.user.paid === true);
  ok('already paid: no second charge', (await call('pay?action=order', s1, {})).body.paid === true);
  // webhook
  const o2 = (await call('pay?action=order', s2, {})).body;
  const wb = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_w', order_id: o2.order_id } } } });
  const post = (sig) => fetch(url + '/api/webhook', { method: 'POST', headers: { 'x-razorpay-signature': sig }, body: wb });
  ok('webhook with bad signature rejected', (await post('nope')).status === 400 && (await call('me', s2)).body.user.paid === false);
  ok('webhook with good signature unlocks', (await post(crypto.createHmac('sha256', 'whsec').update(wb).digest('hex'))).status === 200 && (await call('me', s2)).body.user.paid === true);

  const st = await call('test?action=start', s1, { test_id: 'mock-1' });
  ok('start returns 100 questions without answers or solutions', st.status === 200 && st.body.questions.length === 100 && !JSON.stringify(st.body).match(/"(a|sol|key|answer)"/) && st.body.remaining_sec > 7100, JSON.stringify(st.body).slice(0, 150));
  ok('upcoming test cannot be started', (await call('test?action=start', s1, { test_id: 'mock-2' })).status === 403);
  const again = await call('test?action=start', s1, { test_id: 'mock-1' });
  ok('starting again resumes (same clock)', again.status === 200 && again.body.remaining_sec <= st.body.remaining_sec);
  const sv = await call('test?action=save', s1, { test_id: 'mock-1', state: mkState(q => q.a, true) });
  ok('autosave works', sv.status === 200 && sv.body.remaining_sec > 7000);
  ok('resume returns saved state', (await call('test?action=start', s1, { test_id: 'mock-1' })).body.state.q.length === 100);
  ok('result hidden until submitted', (await call('test?action=result&test=mock-1', s1)).status === 404);
  ok('progress and weak lists are empty before submitting (no answer leak)', (await call('test?action=weak', s1)).body.questions.length === 0 && (await call('test?action=history', s1)).body.tests.length === 0);

  // Asha: 60 right, 20 wrong, 20 skipped, options shuffled => 60*3-20=160
  let k = 0; const pick = q => { k++; return k <= 60 ? q.a : k <= 80 ? (q.a + 1) % 4 : null; };
  const sub = await call('test?action=submit', s1, { test_id: 'mock-1', state: mkState(pick, true) });
  ok('server scores correctly (+3/-1, shuffled options)', sub.body.score === 160 && sub.body.correct === 60 && sub.body.wrong === 20 && sub.body.unattempted === 20, JSON.stringify(sub.body).slice(0, 200));
  ok('rank 1 of 1, review with solutions only now', sub.body.rank === 1 && sub.body.total === 1 && sub.body.review['1'].sol.length > 5 && sub.body.review['1'].a === seed[0].a);
  const dbl = await call('test?action=submit', s1, { test_id: 'mock-1', state: mkState(q => q.a, false) });
  ok('cannot resubmit to improve score', dbl.body.score === 160);
  ok('cannot restart a submitted test', (await call('test?action=start', s1, { test_id: 'mock-1' })).status === 409);
  const res = await call('test?action=result&test=mock-1', s1);
  ok('result can be reopened later', res.body.score === 160 && res.body.questions.length === 100 && res.body.state.q.length === 100);
  const hist = (await call('test?action=history', s1)).body.tests, wk = (await call('test?action=weak', s1)).body.questions;
  ok('history: score, max and subject totals add up', hist.length === 1 && hist[0].score === 160 && hist[0].max === 300 && Object.values(hist[0].subjects).reduce((a, o) => a + o.c, 0) === 60 && Object.values(hist[0].subjects).reduce((a, o) => a + o.n, 0) === 100);
  ok('weak list: 20 wrong first, then 20 skipped, with answers and solutions', wk.length === 40 && wk.slice(0, 20).every(x => x.st === 'bad') && wk.slice(20).every(x => x.st === 'skip') && wk.every(x => x.sol && Number.isInteger(x.a) && x.src_t === 'mock-1'));

  // Bob scores higher -> rank 1; Asha rank 2
  await call('test?action=start', s2, { test_id: 'mock-1' });
  const sb = await call('test?action=submit', s2, { test_id: 'mock-1', state: mkState(q => q.a, false) });
  ok('perfect score = 300, rank 1 of 2', sb.body.score === 300 && sb.body.rank === 1 && sb.body.total === 2);
  ok('first student is now rank 2', (await call('test?action=result&test=mock-1', s1)).body.rank === 2);
  ok('perfect student has no weak questions', (await call('test?action=weak', s2)).body.questions.length === 0);
  // bad state tampering
  await pay(s3); await call('test?action=start', s3, { test_id: 'mock-1' });
  ok('junk state rejected', (await call('test?action=save', s3, { test_id: 'mock-1', state: { q: [1], S: [] } })).status === 400);
  const evil = mkState(q => q.a, false); evil.S.forEach(s => { s.ans = 99; });
  ok('out-of-range answers ignored (score 0)', (await call('test?action=submit', s3, { test_id: 'mock-1', state: evil })).body.score === 0);

  // timer: expire an attempt on the server clock
  const s4 = M.addUser('late@gmail.com'); await pay(s4); await call('test?action=start', s4, { test_id: 'mock-1' });
  await call('test?action=save', s4, { test_id: 'mock-1', state: mkState(q => (q.n <= 10 ? q.a : null), false) });
  const att = M.DB.attempts.find(a => a.user_id === M.users[s4].id); att.started_at = new Date(Date.now() - 125 * 60 * 1000).toISOString();
  const late = await call('test?action=submit', s4, { test_id: 'mock-1', state: mkState(q => q.a, false) });
  ok('late submit: only last autosave counts (30 not 300)', late.body.score === 30 && late.body.late === true, JSON.stringify(late.body).slice(0, 120));
  // closed window
  const s5 = M.addUser('closed@gmail.com'); await pay(s5);
  await call('admin?action=settings', owner, { id: 'mock-1', patch: { closes_at: new Date(Date.now() - 1000).toISOString() } });
  ok('closed test cannot be started by new students', (await call('test?action=start', s5, { test_id: 'mock-1' })).status === 403);
  await call('admin?action=settings', owner, { id: 'mock-1', patch: { closes_at: null } });
  const ov = await call('admin?action=overview', owner);
  ok('admin overview: buyers, revenue, attempts', ov.body.buyers === 5 && ov.body.revenue === 495 && ov.body.tests[0].submitted === 4, JSON.stringify(ov.body).slice(0, 220));
  const csv = await fetch(url + '/api/admin?action=buyers', { headers: { Authorization: 'Bearer ' + owner } }).then(r => r.text());
  ok('buyers CSV has names, emails, mobiles', csv.includes('Asha Verma') && csv.includes('9876543210') && csv.split('\n').length === 6, csv.slice(0, 160));
  const lb = await fetch(url + '/api/admin?action=leaderboard&test=mock-1', { headers: { Authorization: 'Bearer ' + owner } }).then(r => r.text());
  ok('leaderboard CSV sorted', lb.split('\n')[1].startsWith('1,Bob Kumar'), lb.slice(0, 200));

  // load: 200 students at once
  const t0 = Date.now(), N = 200;
  const toks = Array.from({ length: N }, (_, i) => M.addUser('load' + i + '@x.com', { name: 'Load ' + i }));
  await Promise.all(toks.map(async (t, i) => {
    await pay(t); const r = await call('test?action=start', t, { test_id: 'mock-1' }); if (r.status !== 200) throw new Error('start ' + r.status);
    let kk = 0; await call('test?action=save', t, { test_id: 'mock-1', state: mkState(q => (++kk % 2 ? q.a : null), true) });
    const s = await call('test?action=submit', t, { test_id: 'mock-1', state: mkState(q => (kk++ % (i % 7 + 2) ? q.a : (q.a + 1) % 4), true) });
    if (s.status !== 200) throw new Error('submit ' + s.status);
  }));
  const ranks = M.DB.attempts.filter(a => a.submitted_at && a.user_id !== M.users[owner]).length;
  ok('200 simultaneous students all pay, start, autosave, submit (' + (Date.now() - t0) + ' ms)', ranks >= N);
  const top = (await call('test?action=result&test=mock-1', toks[0])).body;
  ok('ranks consistent after load', top.total === ranks && top.rank >= 1 && top.rank <= top.total, top.rank + '/' + top.total);

  // ---- admin data, profile update, paging beyond 1000 rows
  ok('profile: bad mobile rejected', (await call('me?action=profile', s2, { mobile: '12345' })).status === 400);
  ok('profile: mobile saved', (await call('me?action=profile', s2, { mobile: '9123456780' })).body.ok === true && (await call('me', s2)).body.user.mobile === '9123456780');
  const stu = (await call('admin?action=students', owner)).body.students;
  const asha = stu.find(x => x.email === 'asha@gmail.com');
  ok('students list has real rows with payment and scores', stu.length >= 200 && asha.paid === true && asha.mobile === '9876543210' && asha.attempts[0].score === 160, JSON.stringify(asha));
  const pays = (await call('admin?action=payments', owner)).body;
  ok('payments list: paid + abandoned checkouts', pays.paid.length >= 200 && pays.paid[0].email && Array.isArray(pays.abandoned));
  const td = (await call('admin?action=test_detail&test=mock-1', owner)).body;
  ok('test detail: counts, histogram, subjects, hardest, top', td.submitted >= 200 && td.bins.reduce((a, b) => a + b.count, 0) === td.submitted && td.subjects.length === 10 && td.hardest.length === 10 && td.top.length === 20 && td.top[0].rank === 1 && td.best === 300 && td.max === 300, JSON.stringify(td).slice(0, 200));
  const totalAns = td.subjects.reduce((a, x) => a + x.correct + x.wrong + x.skip, 0);
  ok('test detail: every student x question counted once', totalAns === td.submitted * 100, totalAns + ' vs ' + td.submitted * 100);
  const ov2 = (await call('admin?action=overview', owner)).body;
  ok('overview: 14-day series, conversion, in-progress', ov2.series.length === 14 && ov2.series[13].signups >= 200 && ov2.conversion > 0 && typeof ov2.inProgress === 'number' && ov2.tests[0].avg > 0, JSON.stringify(ov2).slice(0, 160));
  for (let i = 0; i < 1300; i++) M.DB.profiles.push({ id: 'bulk-' + i, name: 'Bulk ' + i, email: 'bulk' + i + '@x.com', mobile: '', created_at: new Date().toISOString() });
  const big = (await call('admin?action=students', owner)).body.students;
  ok('more than 1000 students: all are returned (paging works)', big.length >= 1500, big.length);
  const csvAll = await fetch(url + '/api/admin?action=students_csv', { headers: { Authorization: 'Bearer ' + owner } }).then(r => r.text());
  ok('students CSV downloads', csvAll.split('\n').length >= 1500 && csvAll.startsWith('Name,Email,Mobile'));
  const eN = await fetch(url + '/api/admin?action=email_csv&seg=none', { headers: { Authorization: 'Bearer ' + owner } }).then(r => r.text());
  const eT = await fetch(url + '/api/admin?action=email_csv&seg=tried', { headers: { Authorization: 'Bearer ' + owner } }).then(r => r.text());
  ok('email lists: header, only unpaid, first names', eN.startsWith('EMAIL,FIRSTNAME,TEST,SCORE,TESTS_DONE') && eN.includes('bulk5@x.com,Bulk,,,') && eT.startsWith('EMAIL,FIRSTNAME'));
  const eDeny = await call('admin?action=email_csv', 'nobody');
  ok('email lists are admin only', eDeny.status === 403 || eDeny.status === 401, eDeny.status);
  // question reports
  const rp = (a, tok, b) => call('report?action=' + a, tok, b);
  ok('report: needs sign-in', (await rp('submit', null, { test_id: 'mock-1', n: 5, reason: 'wrong' })).status === 401);
  ok('report: free student can report', (await rp('submit', s2, { test_id: 'mock-1', n: 5, reason: 'syllabus', comment: 'Not in the SSC syllabus' })).body.ok === true);
  ok('report: bad reason refused', (await rp('submit', s2, { test_id: 'mock-1', n: 6, reason: 'spam' })).status === 400);
  ok('report: unknown question refused', (await rp('submit', s2, { test_id: 'mock-1', n: 999, reason: 'wrong' })).status === 404);
  await rp('submit', s1, { test_id: 'mock-1', n: 5, reason: 'format', comment: 'x'.repeat(500) });
  await rp('submit', s2, { test_id: 'mock-1', n: 5, reason: 'unclear' });
  ok('report: one report per student per question (update, not duplicate)', (await rp('mine', s2)).body.reports.length === 1 && (await rp('mine', s2)).body.reports[0].reason === 'unclear');
  const rl = (await call('admin?action=reports', owner)).body.reports.find(r => r.n === 5);
  ok('admin sees grouped report: 2 students, status new, long comment cut', rl.count === 2 && rl.status === 'new' && rl.comments.every(c => c.text.length <= 300), JSON.stringify(rl).slice(0, 250));
  ok('students cannot read reports or edit questions', (await call('admin?action=reports', s2)).status === 403 && (await call('admin?action=question_save', s2, { test_id: 'mock-1', n: 5 })).status === 403);
  await call('admin?action=report_set', owner, { test_id: 'mock-1', n: 5, status: 'review', note: 'checking' });
  ok('admin can change the status', (await call('admin?action=reports', owner)).body.reports.find(r => r.n === 5).status === 'review');
  await rp('submit', s2, { test_id: 'mock-1', n: 5, reason: 'wrong' });
  ok('a new student comment reopens the report', (await call('admin?action=reports', owner)).body.reports.find(r => r.n === 5).status === 'new');
  const qd = (await call('admin?action=question&test=mock-1&n=5', owner)).body.question;
  const newAns = (qd.answer + 1) % 4;
  ok('admin can fix the question text', (await call('admin?action=question_save', owner, Object.assign({}, qd, { q: qd.q + ' (fixed)', answer: qd.answer }))).body.answer_changed === false);
  const sv2 = await call('admin?action=question_save', owner, Object.assign({}, qd, { answer: newAns }));
  ok('changing the answer is flagged', sv2.body.answer_changed === true);
  const res2 = await call('test?action=result&test=mock-1', s1);
  ok('old attempt: score unchanged, the corrected question carries a note', res2.body.score === 160 && res2.body.review['5'].fx === true && !res2.body.review['6'].fx);
  ok('report: withdraw works', (await rp('withdraw', s2, { test_id: 'mock-1', n: 5 })).body.ok === true && (await rp('mine', s2)).body.reports.length === 0);
  const floodU = M.addUser('flood@x.com', { name: 'Flood' }); await call('me', floodU);
  let lim = 0; for (let i = 1; i <= 25; i++) { const r = await rp('submit', floodU, { test_id: 'mock-1', n: i, reason: 'other' }); if (r.status === 429) { lim = i; break; } }
  ok('report: daily limit stops flooding (20)', lim === 21, lim);
  // discount codes + free pass
  const aC = (await call('admin?action=code_save', owner, { code: 'half50', percent: 50, max_uses: 1, note: 'test' })).body;
  ok('admin can create a code', aC.ok === true);
  ok('code needs percent or rupees, not both', (await call('admin?action=code_save', owner, { code: 'BAD1', percent: 10, flat: 5 })).status === 400);
  ok('students cannot create codes', (await call('admin?action=code_save', s2, { code: 'HACK', percent: 100 })).status === 403);
  const sCd = M.addUser('code1@x.com', { name: 'Code One' }), sCd2 = M.addUser('code2@x.com', { name: 'Code Two' });
  await call('me', sCd); await call('me', sCd2);
  ok('code check shows the new price', (await call('pay?action=coupon', sCd, { code: ' Half50 ' })).body.amount === 49.5);
  ok('unknown code is refused', (await call('pay?action=coupon', sCd, { code: 'NOPE' })).status === 400);
  const oc = (await call('pay?action=order', sCd, { code: 'HALF50' })).body;
  ok('order uses the discounted amount', oc.amount === 4950, JSON.stringify(oc));
  await call('pay?action=verify', sCd, { razorpay_order_id: oc.order_id, razorpay_payment_id: 'pay_c1', razorpay_signature: sign(oc.order_id, 'pay_c1') });
  ok('discounted payment unlocks', (await call('me', sCd)).body.user.paid === true);
  ok('code with limit 1 is used up after one payment', (await call('pay?action=order', sCd2, { code: 'HALF50' })).status === 400);
  const codes = (await call('admin?action=codes', owner)).body.codes.find(c => c.code === 'HALF50');
  ok('admin sees uses and money for the code', codes.used === 1 && codes.revenue === 49.5, JSON.stringify(codes));
  await call('admin?action=code_save', owner, { code: 'FREE100', percent: 100 });
  ok('100% code unlocks with no payment', (await call('pay?action=order', sCd2, { code: 'FREE100' })).body.paid === true && (await call('me', sCd2)).body.user.paid === true);
  await call('admin?action=code_save', owner, { code: 'OFFLATER', flat: 30 });
  await call('admin?action=code_toggle', owner, { code: 'OFFLATER', active: false });
  const sCd3 = M.addUser('code3@x.com', { name: 'Code Three' }); await call('me', sCd3);
  ok('turned-off code is refused', (await call('pay?action=coupon', sCd3, { code: 'OFFLATER' })).status === 400);
  ok('grant: unknown email is refused', (await call('admin?action=grant', owner, { email: 'ghost@x.com' })).status === 404);
  ok('grant: students cannot use it', (await call('admin?action=grant', s2, { email: 'code3@x.com' })).status === 403);
  ok('grant: gives free access', (await call('admin?action=grant', owner, { email: 'code3@x.com' })).body.ok === true && (await call('me', sCd3)).body.user.paid === true);
  ok('grant: second time says already has access', (await call('admin?action=grant', owner, { email: 'code3@x.com' })).status === 409);
  const ovFree = (await call('admin?action=overview', owner)).body;
  ok('free passes do not count as buyers or revenue', ovFree.buyers === (await call('admin?action=payments', owner)).body.paid.filter(x => x.amount > 0).map(x => x.email).filter((e, i, a) => a.indexOf(e) === i).length);

  // ---- multiple exams: one pass per exam ----
  const exs0 = (await call('admin?action=exams', owner)).body.exams;
  ok('exams: SSC JE exists by default with the current price', exs0.length >= 1 && exs0[0].id === 'ssc-je' && exs0[0].price === 99);
  ok('exams: students cannot manage exams', (await call('admin?action=exam_save', s2, { id: 'bhel', title: 'x', short: 'x', price: 99, mrp: 199 })).status === 403);
  ok('exams: MRP below price is refused', (await call('admin?action=exam_save', owner, { id: 'bhel', title: 'BHEL ET', short: 'BHEL', price: 99, mrp: 50 })).status === 400);
  ok('exams: create BHEL with its own price', (await call('admin?action=exam_save', owner, { id: 'ssc-je', title: 'SSC JE / IMD Scientific Assistant (CSE)', short: 'SSC JE', price: 99, mrp: 199, published: true, sort: 1 })).body.ok && (await call('admin?action=exam_save', owner, { id: 'bhel', title: 'BHEL Engineer Trainee (CSE)', short: 'BHEL', price: 149, mrp: 299, published: false, sort: 2 })).body.ok);
  ok('exams: unpublished exam is hidden from students', !(await call('me', s2)).body.exams.some(e => e.id === 'bhel'));
  ok('exams: unpublished exam cannot be bought', (await call('pay?action=order', s2, { exam: 'bhel' })).status === 404);
  const bh = await call('admin?action=import', owner, { test: { id: 'bhel-mock-1', title: 'BHEL Mock 1', duration_min: 60, exam: 'bhel', published: true }, questions: seed.slice(0, 10) });
  ok('exams: import a test into BHEL', bh.body.ok === true);
  ok('exams: import into an unknown exam is refused', (await call('admin?action=import', owner, { test: { id: 'zzz-mock-1', title: 'Z', exam: 'nope' }, questions: seed.slice(0, 3) })).status === 400);
  await call('admin?action=exam_save', owner, { id: 'bhel', title: 'BHEL Engineer Trainee (CSE)', short: 'BHEL', price: 149, mrp: 299, published: true, sort: 2 });
  const sBh = M.addUser('bhel1@x.com', { name: 'Bhel One' }); await call('me', sBh);
  const meB = (await call('me', sBh)).body;
  ok('exams: me lists published exams and tests carry their exam', meB.exams.some(e => e.id === 'bhel' && e.price === 149) && meB.tests.find(t => t.id === 'bhel-mock-1').exam === 'bhel' && meB.tests.find(t => t.id === 'mock-1').exam === 'ssc-je');
  ok('exams: unpaid student is blocked on a BHEL test', (await call('test?action=start', sBh, { test_id: 'bhel-mock-1' })).status === 402);
  const oB = await call('pay?action=order', sBh, { exam: 'bhel' });
  ok('exams: BHEL order uses the BHEL price', oB.body.amount === 14900, JSON.stringify(oB.body));
  const pidB = 'pay_bh1';
  await call('pay?action=verify', sBh, { razorpay_order_id: oB.body.order_id, razorpay_payment_id: pidB, razorpay_signature: sign(oB.body.order_id, pidB) });
  const meB2 = (await call('me', sBh)).body.user;
  ok('exams: BHEL pass unlocks BHEL only', meB2.paid_exams.join() === 'bhel' && meB2.paid === false);
  ok('exams: BHEL student can start a BHEL test', (await call('test?action=start', sBh, { test_id: 'bhel-mock-1' })).status === 200);
  ok('exams: but not an SSC JE paid test', (await call('test?action=start', sBh, { test_id: 'ch-em-sectional' })).status === 402);
  ok('exams: SSC JE buyers cannot start BHEL tests', (await call('test?action=start', sCd, { test_id: 'bhel-mock-1' })).status === 402);
  ok('exams: already-bought exam does not create a second order', (await call('pay?action=order', sBh, { exam: 'bhel' })).body.paid === true);
  await call('admin?action=code_save', owner, { code: 'SSCONLY', percent: 10, exam: 'ssc-je' });
  ok('exams: a code made for SSC JE is refused on BHEL', (await call('pay?action=coupon', sCd3, { code: 'SSCONLY', exam: 'bhel' })).status === 400);
  ok('exams: the same code works on SSC JE', (await call('pay?action=coupon', s1, { code: 'SSCONLY', exam: 'ssc-je' })).body.amount === 89.1);
  ok('exams: grant free BHEL pass', (await call('admin?action=grant', owner, { email: 'code3@x.com', exam: 'bhel' })).body.exam === 'BHEL' && (await call('me', sCd3)).body.user.paid_exams.length === 2);
  ok('exams: payments show the exam', (await call('admin?action=payments', owner)).body.paid.some(x => x.exam === 'bhel'));
  ok('exams: history only lists the asked exam', (await call('test?action=history&exam=bhel', sCd3)).status === 200);
  {
  // ---- BPSC TRE pattern: option E, 1/3 off for wrong or unmarked, parts, language qualifying ----
  await call('admin?action=exam_save', owner, { id: 'bpsc-tre-cs', title: 'BPSC TRE 4.0 Computer Science', short: 'BPSC TRE', price: 149, mrp: 249, published: true });
  const bq = Array.from({ length: 150 }, (_, i) => ({ n: i + 1, s: i < 30 ? 'Language' : i < 70 ? 'General Studies' : 'Computer Science', q: 'Q' + (i + 1), o: ['a', 'b', 'c', 'd'], a: 0, d: 'Medium', sol: 's', key: '' }));
  ok('bpsc: unknown marking rules are refused', (await call('admin?action=import', owner, { test: { id: 'bpsc-bad', title: 'x', exam: 'bpsc-tre-cs', rules: 'nope' }, questions: bq })).status === 400);
  ok('bpsc: question numbers must run 1..N', (await call('admin?action=import', owner, { test: { id: 'bpsc-bad', title: 'x', exam: 'bpsc-tre-cs', rules: 'bpsc-tre' }, questions: bq.map(q => Object.assign({}, q, { n: q.n + 1 })) })).status === 400);
  const bi = await call('admin?action=import', owner, { test: { id: 'bpsc-tre-cs-mock-1', title: 'BPSC TRE Mock 1', exam: 'bpsc-tre-cs', rules: 'bpsc-tre', published: true }, questions: bq });
  ok('bpsc: admin imports a 150-question test with the BPSC rules', bi.status === 200 && bi.body.questions === 150, JSON.stringify(bi.body));
  const bt = (await call('me')).body.tests.find(t => t.id === 'bpsc-tre-cs-mock-1');
  ok('bpsc: test is 150 marks, 150 minutes, carries parts and the 1/3 rule', bt && bt.total_marks === 150 && bt.duration_min === 150 && bt.pattern.neg.join() === '1,3' && bt.pattern.parts.length === 3 && bt.pattern.parts[0].qualify_pct === 30, JSON.stringify(bt));
  const sBp = M.addUser('bpsc1@x.com', { name: 'Bpsc One' }); await call('me', sBp);
  ok('bpsc: unpaid student is blocked', (await call('test?action=start', sBp, { test_id: 'bpsc-tre-cs-mock-1' })).status === 402);
  const oBp = await call('pay?action=order', sBp, { exam: 'bpsc-tre-cs' });
  ok('bpsc: order uses the BPSC price', oBp.body.amount === 14900, JSON.stringify(oBp.body));
  await call('pay?action=verify', sBp, { razorpay_order_id: oBp.body.order_id, razorpay_payment_id: 'pay_bp1', razorpay_signature: sign(oBp.body.order_id, 'pay_bp1') });
  const stB = await call('test?action=start', sBp, { test_id: 'bpsc-tre-cs-mock-1' });
  ok('bpsc: paid student starts the test', stB.status === 200 && stB.body.questions.length === 150);
  // 110 right (30 language + 40 GS + 40 CS), 25 wrong, 10 marked E, 5 left blank  =>  110 - 30/3 = 100
  const ord = [0, 1, 2, 3], bS = { v: 1, cur: 0, spent: 5, cfg: { order: 'mix', min: 150, name: 'x' }, q: bq.map(q => [q.n, ord]),
    S: bq.map((q, i) => ({ ans: i < 110 ? 0 : i < 135 ? 1 : i < 145 ? 4 : null, mark: false, bm: false, vis: true, t: 1, tag: '' })) };
  const svB = await call('test?action=save', sBp, { test_id: 'bpsc-tre-cs-mock-1', state: bS });
  ok('bpsc: saving a state with option E is accepted', svB.status === 200, JSON.stringify(svB.body));
  const rs = await call('test?action=submit', sBp, { test_id: 'bpsc-tre-cs-mock-1', state: bS });
  ok('bpsc: 110 right, 25 wrong, 10 E, 5 blank scores exactly 100', rs.status === 200 && rs.body.score === 100 && rs.body.correct === 110 && rs.body.wrong === 25 && rs.body.skipped === 10 && rs.body.unattempted === 5 && rs.body.max === 150, JSON.stringify(rs.body).slice(0, 300));
  const rp = rs.body.report;
  ok('bpsc: part report adds up (language qualified, merit = GS + CS)', rp && rp.parts.length === 3 && rp.parts[0].qualified === true && rp.parts[0].marks === 30 && rp.merit.max === 120 && rp.merit.marks === 70 && rp.lang_ok, JSON.stringify(rp));
  ok('bpsc: marks lost are split into wrong and unmarked', rp.lost.wrong === 8.3333 && rp.lost.blank === 1.6667, JSON.stringify(rp.lost));
  ok('bpsc: cutoffs are compared with the merit marks (General needs 48)', rp.cutoffs[0].need === 48 && rp.cutoffs[0].met === true && rp.cutoffs.length === 4);
  ok('bpsc: reloading the result gives the same report', JSON.stringify((await call('test?action=result&test=bpsc-tre-cs-mock-1', sBp)).body.report) === JSON.stringify(rp));
  // failing the language part, and a fractional score
  const sBp2 = M.addUser('bpsc2@x.com', { name: 'Bpsc Two' }); await call('me', sBp2); await call('admin?action=grant', owner, { email: 'bpsc2@x.com', exam: 'bpsc-tre-cs' });
  await call('test?action=start', sBp2, { test_id: 'bpsc-tre-cs-mock-1' });
  const bS2 = Object.assign({}, bS, { S: bq.map((q, i) => ({ ans: i < 5 ? 0 : i < 6 ? 1 : i >= 30 && i < 120 ? 0 : null, mark: false, bm: false, vis: true, t: 1, tag: '' })) });
  const rs2 = (await call('test?action=submit', sBp2, { test_id: 'bpsc-tre-cs-mock-1', state: bS2 })).body;
  ok('bpsc: fractional score is stored (95 right, 1 wrong, 54 blank = 95 - 55/3)', rs2.score === 76.6667 && rs2.report.parts[0].qualified === false && rs2.report.lang_ok === false, JSON.stringify(rs2.score) + ' ' + JSON.stringify(rs2.report.parts[0]));
  ok('bpsc: the better score ranks first', rs.body.rank === 1 && (await call('test?action=result&test=bpsc-tre-cs-mock-1', sBp2)).body.rank === 2);
  const hist = (await call('test?action=history&exam=bpsc-tre-cs', sBp)).body.tests;
  ok('bpsc: history works with fractions and E counts as skipped', hist.length === 1 && hist[0].score === 100 && hist[0].unattempted === 15, JSON.stringify(hist[0]).slice(0, 200));
  ok('bpsc: a normal SSC JE test still scores +3 / -1', (await call('admin?action=test_detail&test=mock-1', owner)).body.test.pattern === null);
  // an 80-question subject-only test
  await call('admin?action=import', owner, { test: { id: 'bpsc-tre-cs-mock-2', title: 'BPSC TRE Mock 2', exam: 'bpsc-tre-cs', rules: 'bpsc-tre', published: true }, questions: bq.slice(0, 80) });
  ok('bpsc: an 80-question test gets one Computer Science part', (await call('me')).body.tests.find(t => t.id === 'bpsc-tre-cs-mock-2').pattern.parts.map(p => p.name + p.to).join() === 'Computer Science80');
  }
  const cfg = (await call('config')).body;
  ok('config reports no missing settings in the test setup', Array.isArray(cfg.missing) && cfg.missing.length === 0 && cfg.price === 99);
  // ---- BPSC TRE with many subjects (grouped, one pass per subject) ----
  {
    const bq = Array.from({ length: 150 }, (_, i) => ({ n: i + 1, s: i < 30 ? 'Language' : i < 70 ? 'General Studies' : 'Mathematics', q: 'Q' + (i + 1), o: ['a', 'b', 'c', 'd'], a: 0, d: 'Medium', sol: 's', key: '' }));
    const sv = (o) => call('admin?action=exam_save', owner, Object.assign({ price: 149, mrp: 249, published: true }, o));
    ok('subjects: a group needs a class level', (await sv({ id: 'bpsc-9-math', title: 'BPSC Maths 9-10', short: 'Mathematics', grp: 'bpsc-tre' })).status === 400);
    ok('subjects: unknown group is refused', (await sv({ id: 'bpsc-9-math', title: 'x', short: 'x', grp: 'nope', level: '9-10' })).status === 400);
    ok('subjects: create Class 9-10 Maths and Class 11-12 Physics', (await sv({ id: 'bpsc-9-math', title: 'BPSC TRE 4.0 Mathematics (TGT, Class 9-10)', short: 'Mathematics', grp: 'bpsc-tre', level: '9-10', price: 149 })).body.ok && (await sv({ id: 'bpsc-12-phy', title: 'BPSC TRE 4.0 Physics (PGT, Class 11-12)', short: 'Physics', grp: 'bpsc-tre', level: '11-12', price: 199, mrp: 299 })).body.ok);
    await sv({ id: 'bpsc-tre-cs', title: 'BPSC TRE 4.0 Computer Science (PGT, Class 11-12)', short: 'Computer Science', grp: 'bpsc-tre', level: '11-12' });
    const gm = (await call('me', s2)).body.exams;
    ok('subjects: me exposes group and level', gm.find(e => e.id === 'bpsc-12-phy').grp === 'bpsc-tre' && gm.find(e => e.id === 'bpsc-12-phy').level === '11-12' && gm.find(e => e.id === 'ssc-je').grp === '');
    const bx = await call('admin?action=import', owner, { test: { id: 'bpsc-9-math-mock-1', title: 'Maths Mock 1', exam: 'bpsc-9-math', rules: 'bpsc-tre', published: true }, questions: bq });
    ok('subjects: a subject takes a 150-question BPSC mock', bx.status === 200 && bx.body.questions === 150, JSON.stringify(bx.body));
    const sM = M.addUser('maths@x.com', { name: 'Maths Kid', mobile: '9876543210' }); await call('me', sM);
    ok('subjects: unpaid student is blocked', (await call('test?action=start', sM, { test_id: 'bpsc-9-math-mock-1' })).status === 402);
    ok('subjects: Maths order uses the Maths price', (await call('pay?action=order', sM, { exam: 'bpsc-9-math' })).body.amount === 14900);
    ok('subjects: Physics order uses its own price', (await call('pay?action=order', sM, { exam: 'bpsc-12-phy' })).body.amount === 19900);
    await call('admin?action=grant', owner, { email: 'maths@x.com', exam: 'bpsc-9-math' });
    ok('subjects: the Maths pass opens Maths only', (await call('test?action=start', sM, { test_id: 'bpsc-9-math-mock-1' })).status === 200 && (await call('test?action=start', sM, { test_id: 'bpsc-tre-cs-mock-1' })).status === 402);
  }
  console.log('\n' + pass + ' checks passed' + (process.exitCode ? ', SOME FAILED' : ''));
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
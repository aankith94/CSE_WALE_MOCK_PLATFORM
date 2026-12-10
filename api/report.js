// Students flag a question. Any signed-in student (free or paid) can report; the owner reviews them in the admin Reports tab.
const L = require('./_lib');
const enc = encodeURIComponent;
const REASONS = ['syllabus', 'wrong', 'unclear', 'format', 'other'];
const DAILY = 20;
module.exports = L.wrap(async req => {
  const user = await L.getUser(req);
  const action = L.q(req).get('action');
  if (action === 'mine') {
    const rows = await L.select('question_reports', 'user_id=eq.' + user.id + '&select=test_id,n,reason,comment&limit=1000');
    return { reports: rows };
  }
  if (req.method !== 'POST') throw L.err(405, 'POST only');
  const b = L.body(req), n = parseInt(b.n), test_id = String(b.test_id || '');
  if (!test_id || !(n > 0)) throw L.err(400, 'Question not found.');
  const mine = 'user_id=eq.' + user.id + '&test_id=eq.' + enc(test_id) + '&n=eq.' + n;
  if (action === 'withdraw') { await L.remove('question_reports', mine); return { ok: true }; }
  if (action !== 'submit') throw L.err(400, 'Unknown action.');
  if (!REASONS.includes(b.reason)) throw L.err(400, 'Choose what is wrong with the question.');
  const comment = String(b.comment || '').trim().slice(0, 300);
  if (!(await L.select('questions', 'test_id=eq.' + enc(test_id) + '&n=eq.' + n + '&select=n&limit=1'))[0]) throw L.err(404, 'Question not found.');
  await L.ensureProfile(user);
  const old = (await L.select('question_reports', mine + '&limit=1'))[0], now = new Date().toISOString();
  if (!old) {
    const since = Date.now() - 864e5;
    const recent = (await L.select('question_reports', 'user_id=eq.' + user.id + '&select=created_at&limit=200')).filter(r => Date.parse(r.created_at) > since).length;
    if (recent >= DAILY) throw L.err(429, 'You have sent many reports today. Please try again tomorrow.');
    await L.insert('question_reports', { user_id: user.id, test_id, n, reason: b.reason, comment });
  } else {
    await L.update('question_reports', mine, { reason: b.reason, comment, status: 'new', updated_at: now });
  }
  return { ok: true };
});
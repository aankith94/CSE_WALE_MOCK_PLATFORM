// Marking rules. Most tests use the plain rule (+positive for right, -negative for wrong).
// A test can carry a "pattern" (BPSC TRE style): five options with E = skip, a fractional penalty for wrong
// answers AND for questions left unmarked, and parts (Language / General Studies / Subject) with a qualifying mark.
const BPSC_CUTOFFS = [{ label: 'General', pct: 40 }, { label: 'BC', pct: 36.5 }, { label: 'EBC', pct: 34 }, { label: 'SC / ST / Women / Divyang', pct: 32 }];

// Presets an admin can pick when importing a test. The parts are chosen from the number of questions.
function preset(id, n) {
  if (id === 'bpsc-tre') {
    const base = { kind: 'bpsc', opts: 5, neg: [1, 3], blank_penalty: true, cutoffs: BPSC_CUTOFFS };
    const part = (name, from, to, extra) => Object.assign({ name, from, to, merit: true }, extra);
    let parts;
    if (n === 150) parts = [part('Language', 1, 30, { merit: false, qualify_pct: 30 }), part('General Studies', 31, 70), part('Computer Science', 71, 150)];
    else if (n === 120) parts = [part('General Studies', 1, 40), part('Computer Science', 41, 120)];
    else if (n === 80) parts = [part('Computer Science', 1, 80)];
    else parts = [part('All questions', 1, n)];
    return Object.assign(base, { parts });
  }
  return null;
}
const PRESETS = ['bpsc-tre'];

const patternOf = t => (t && t.pattern && typeof t.pattern === 'object' && Array.isArray(t.pattern.parts) && Array.isArray(t.pattern.neg)) ? t.pattern : null;
const r4 = x => Math.round(x * 10000) / 10000;

// rows: [{n, answer}], ans: {n: 0..3 = chosen option, 4 = E (skip)}. Returns totals, score and (for a pattern) the part report.
function evaluate(test, rows, ans) {
  const pat = patternOf(test), pos = test.positive;
  let c = 0, w = 0, e = 0, b = 0;
  const parts = pat ? pat.parts.map(p => ({ name: p.name, from: p.from, to: p.to, merit: p.merit !== false, qualify_pct: p.qualify_pct || 0, n: 0, c: 0, w: 0, e: 0, b: 0 })) : null;
  rows.forEach(r => {
    const a = ans[r.n];
    const k = a === undefined ? 'b' : (a === 4 && pat) ? 'e' : a === r.answer ? 'c' : 'w';
    if (k === 'c') c++; else if (k === 'w') w++; else if (k === 'e') e++; else b++;
    if (parts) { const p = parts.find(x => r.n >= x.from && r.n <= x.to); if (p) { p.n++; p[k]++; } }
  });
  if (!pat) return { c, w, e: 0, b: rows.length - c - w, score: c * pos - w * test.negative, report: null };
  const [num, den] = pat.neg, lose = (wrong, blank) => (wrong + (pat.blank_penalty ? blank : 0)) * pos * num / den;
  const score = r4(c * pos - lose(w, b));
  let mm = 0, mx = 0;
  parts.forEach(p => {
    p.marks = r4(p.c * pos - lose(p.w, p.b)); p.max = p.n * pos;
    if (p.qualify_pct) p.qualified = p.marks >= p.qualify_pct / 100 * p.max;
    if (p.merit) { mm += p.marks; mx += p.max; }
  });
  const merit = { marks: r4(mm), max: mx };
  const cutoffs = (pat.cutoffs || []).map(x => ({ label: x.label, pct: x.pct, need: r4(x.pct / 100 * mx), met: mm >= x.pct / 100 * mx }));
  const lost = { wrong: r4(w * pos * num / den), blank: pat.blank_penalty ? r4(b * pos * num / den) : 0 };
  return { c, w, e, b, score, report: { parts: parts.map(({ from, to, ...p }) => p), merit, cutoffs, lost, lang_ok: parts.every(p => !p.qualify_pct || p.qualified) } };
}
module.exports = { preset, PRESETS, patternOf, evaluate, r4 };
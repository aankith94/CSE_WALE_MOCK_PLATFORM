// Razorpay: create an order on the server, then verify the signature on the server.
const L = require('./_lib');
async function markPaid(orderId, paymentId) {
  const rows = await L.update('purchases', 'razorpay_order_id=eq.' + encodeURIComponent(orderId) + '&status=neq.paid',
    { status: 'paid', razorpay_payment_id: paymentId || null, paid_at: new Date().toISOString() });
  return rows.length;
}
const norm = c => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);
// Works out the price after a discount code. Throws a clear message if the code cannot be used.
async function priceWith(raw, exam) {
  const base = exam.price_paise, code = norm(raw);
  if (!code) return { base, amount: base, code: null };
  const c = (await L.select('coupons', 'code=eq.' + encodeURIComponent(code) + '&limit=1'))[0];
  if (!c || !c.active) throw L.err(400, 'This code is not valid.');
  if (c.exam && c.exam !== exam.id) throw L.err(400, 'This code is not valid for ' + (exam.short || exam.title) + '.');
  if (c.max_uses != null && (await L.count('purchases', 'coupon=eq.' + encodeURIComponent(code) + '&status=eq.paid')) >= c.max_uses) throw L.err(400, 'This code has reached its limit.');
  let amount = c.percent ? Math.round(base * (100 - c.percent) / 100) : base - (c.flat_paise || 0);
  amount = Math.max(0, amount);
  if (amount > 0 && amount < 100) amount = 100;          // Razorpay minimum is Rs 1
  return { base, amount, code, row: c };
}
module.exports = L.wrap(async req => {
  if (req.method !== 'POST') throw L.err(405, 'POST only');
  const user = await L.getUser(req);
  const action = L.q(req).get('action');
  const exam = await L.getExam(L.body(req).exam);
  if (!exam || !exam.published || exam.soon) throw L.err(404, 'This exam is not available yet.');
  if (action === 'coupon') {
    const p = await priceWith(L.body(req).code, exam);
    return { ok: true, code: p.code, base: p.base / 100, amount: p.amount / 100 };
  }
  const secret = L.env('RAZORPAY_KEY_SECRET'), keyId = L.env('RAZORPAY_KEY_ID');
  if (!secret || !keyId) throw L.err(503, 'Payments are not set up yet.');
  if (action === 'order') {
    await L.ensureProfile(user);
    if (await L.isPaid(user.id, exam.id)) return { paid: true };
    const p = await priceWith(L.body(req).code, exam), amount = p.amount;
    if (amount === 0) {                                     // 100% off: no payment window needed
      const id = 'code_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await L.insert('purchases', { user_id: user.id, razorpay_order_id: id, amount: 0, status: 'paid', paid_at: new Date().toISOString(), coupon: p.code, source: 'code', exam: exam.id });
      if (p.row.max_uses != null && (await L.count('purchases', 'coupon=eq.' + encodeURIComponent(p.code) + '&status=eq.paid')) > p.row.max_uses) {
        await L.remove('purchases', 'razorpay_order_id=eq.' + id); throw L.err(400, 'This code has reached its limit.');
      }
      return { paid: true };
    }
    const r = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(keyId + ':' + secret).toString('base64') },
      body: JSON.stringify({ amount, currency: 'INR', receipt: 'cw_' + Date.now().toString(36), notes: { user_id: user.id, email: user.email, exam: exam.id } })
    });
    const o = await r.json();
    if (!r.ok) throw L.err(502, 'Could not start the payment. Please try again.');
    await L.insert('purchases', Object.assign({ user_id: user.id, razorpay_order_id: o.id, amount, status: 'created', exam: exam.id }, p.code ? { coupon: p.code } : {}));
    return { order_id: o.id, amount, currency: 'INR', key_id: keyId };
  }
  if (action === 'verify') {
    const b = L.body(req);
    const { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: sig } = b;
    if (!oid || !pid || !sig) throw L.err(400, 'Missing payment details.');
    if (!L.safeEq(L.hmac(secret, oid + '|' + pid), sig)) throw L.err(400, 'Payment could not be verified.');
    const mine = await L.select('purchases', 'razorpay_order_id=eq.' + encodeURIComponent(oid) + '&user_id=eq.' + user.id + '&limit=1');
    if (!mine[0]) throw L.err(404, 'Order not found.');
    await markPaid(oid, pid);
    return { ok: true };
  }
  throw L.err(400, 'Unknown action');
});
module.exports.markPaid = markPaid;
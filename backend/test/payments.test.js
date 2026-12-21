// backend/test/payments.test.js
// Automated tests for Module 14: payments (sandbox mode).
// Run with: npm test
// A fresh test consumer books the demo electrician twice; one job is paid
// online (sandbox), the other in cash. Everything is removed at the end.

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '1000';
process.env.PAYMENT_MODE = 'sandbox';
process.env.PLATFORM_FEE_PERCENT = '10';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sentInTests } = require('../src/utils/email');
const { call, loginAs, TEST_ADMIN, ensureTestAdmin } = require('./helpers');

const EMAIL = `t14.consumer.${Date.now()}@example.test`;
const PASSWORD = 'Strong-pass-2026';
let server, base, me, other, provider, plumber, admin, myUserId;
let b1, b2, listings;
const api = (method, p, body, cookie) => call(base, method, p, body, cookie);
const pay = (b, extra = {}) => api('POST', `/bookings/${b}/pay`, { method: 'jazzcash', wallet: '03001234567', otp: '123456', ...extra }, me);

function inDays(days) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
}

before(async () => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await ensureTestAdmin();
  admin = await loginAs(base, TEST_ADMIN.email, TEST_ADMIN.password);
  await api('POST', '/auth/register/consumer', { full_name: 'Test Consumer Fourteen', email: EMAIL, password: PASSWORD, phone: '03001414141', city: 'Bahawalpur' });
  const token = [...sentInTests].reverse().find(e => e.to === EMAIL).text.match(/token=([0-9a-f]{64})/)[1];
  await api('POST', '/auth/verify-email', { token });
  me = await loginAs(base, EMAIL, PASSWORD);
  [[{ user_id: myUserId }]] = await pool.query('SELECT user_id FROM users WHERE email = ?', [EMAIL]);
  provider = await loginAs(base, 'demo.electrician@example.com', process.env.DEMO_PASSWORD);
  plumber = await loginAs(base, 'demo.plumber@example.com', process.env.DEMO_PASSWORD);
  other = await loginAs(base, 'demo.consumer2@example.com', process.env.DEMO_PASSWORD);
  [listings] = await pool.query(
    `SELECT sl.listing_id FROM service_listings sl JOIN provider_profiles pp ON pp.provider_id = sl.provider_id
     JOIN users u ON u.user_id = pp.user_id WHERE u.email = 'demo.electrician@example.com' AND sl.is_active = TRUE ORDER BY sl.listing_id`);
  for (const [i, l] of listings.slice(0, 2).entries()) {
    const r = await api('POST', '/bookings', { listing_id: l.listing_id, preferred_datetime: inDays(2 + i), service_address: 'House 14, Street 4, Model Town, Bahawalpur' }, me);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    if (i === 0) b1 = r.body.data.booking_id; else b2 = r.body.data.booking_id;
  }
});

after(async () => {
  const [mine] = await pool.query('SELECT booking_id FROM bookings WHERE consumer_id = ?', [myUserId]);
  const ids = mine.map(b => b.booking_id);
  if (ids.length) {
    await pool.query('DELETE FROM notifications WHERE related_booking_id IN (?)', [ids]);
    await pool.query('DELETE FROM bookings WHERE booking_id IN (?)', [ids]);   // payments go with them (CASCADE)
  }
  await pool.query('DELETE FROM users WHERE email = ?', [EMAIL]);
  server.close();
  await pool.end();
});

test('Y1 no payment request before the work starts; only the booking\'s own provider can ask', async () => {
  const early = await api('POST', `/provider/bookings/${b1}/payment-request`, { amount: 1500 }, provider);
  assert.equal(early.status, 409);
  assert.equal((await api('POST', `/provider/bookings/${b1}/accept`, {}, provider)).status, 200);
  assert.equal((await api('POST', `/provider/bookings/${b1}/start`, {}, provider)).status, 200);
  assert.equal((await api('POST', `/provider/bookings/${b1}/payment-request`, { amount: 1500 }, plumber)).status, 404);
  assert.equal((await api('POST', `/provider/bookings/${b1}/payment-request`, { amount: 50 }, provider)).status, 400);
  assert.equal((await pay(b1)).status, 409);                       // nothing to pay yet
});

test('Y2 provider asks for Rs 1,500: customer sees it and is notified', async () => {
  const r = await api('POST', `/provider/bookings/${b1}/payment-request`, { amount: 1500 }, provider);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.data.payment.status, r.body.data.payment.amount], ['requested', 1500]);
  const mine = (await api('GET', `/bookings/${b1}`, null, me)).body.data;
  assert.equal(mine.payment.amount, 1500);
  const notes = (await api('GET', '/notifications', null, me)).body.data.results;
  assert.ok(notes.some(n => n.type === 'payment' && n.message.includes('Rs 1,500')));
});

test('Y3 online pay: wrong code, bad wallet, declined wallet and other customers are refused; nothing saved', async () => {
  const code = await pay(b1, { otp: '000000' });
  assert.equal(code.status, 400);
  assert.ok(code.body.error.details.otp);
  const wal = await pay(b1, { wallet: '12345', method: 'paypal' });
  assert.equal(wal.status, 400);
  assert.ok(wal.body.error.details.wallet && wal.body.error.details.method);
  const declined = await pay(b1, { wallet: '03000000000' });
  assert.equal(declined.status, 402);
  assert.equal((await api('POST', `/bookings/${b1}/pay`, { method: 'jazzcash', wallet: '03001234567', otp: '123456' }, other)).status, 404);
  const [[p]] = await pool.query('SELECT status, method, gateway_ref FROM payments WHERE booking_id = ?', [b1]);
  assert.deepEqual([p.status, p.method, p.gateway_ref], ['requested', null, null]);
});

test('Y4 two payments at the same moment: exactly one succeeds; 10% fee; provider notified; only last 4 digits kept', async () => {
  const results = await Promise.all([pay(b1, { method: 'easypaisa' }), pay(b1, { method: 'easypaisa' })]);
  const codes = results.map(r => r.status).sort();
  assert.deepEqual(codes, [200, 409]);
  const ok = results.find(r => r.status === 200).body.data;
  assert.match(ok.receipt.ref, /^SBX-EP-[0-9A-F]{12}$/);
  assert.equal(ok.receipt.platform_fee, 150);
  assert.equal(ok.receipt.is_test, true);
  assert.equal(ok.booking.payment.status, 'paid');
  const [[p]] = await pool.query('SELECT * FROM payments WHERE booking_id = ?', [b1]);
  assert.deepEqual([p.method, p.wallet_last4, Number(p.platform_fee), p.is_test], ['easypaisa', '4567', 150, 1]);
  const notes = (await api('GET', '/notifications', null, provider)).body.data.results;
  assert.ok(notes.some(n => n.related_booking_id === b1 && n.message.includes('paid online') && n.message.includes('test mode')));
  assert.equal((await pay(b1)).status, 409);                                    // cannot pay twice
  assert.equal((await api('POST', `/provider/bookings/${b1}/payment-request`, { amount: 2000 }, provider)).status, 409);
  assert.equal((await api('POST', `/provider/bookings/${b1}/payment-cash`, {}, provider)).status, 409);
});

test('Y5 cash: provider withdraws, asks again, then confirms cash received (no fee, no gateway)', async () => {
  assert.equal((await api('POST', `/provider/bookings/${b2}/accept`, {}, provider)).status, 200);
  assert.equal((await api('POST', `/provider/bookings/${b2}/complete`, {}, provider)).status, 200);
  assert.equal((await api('POST', `/provider/bookings/${b2}/payment-cash`, {}, provider)).status, 409);   // not asked yet
  await api('POST', `/provider/bookings/${b2}/payment-request`, { amount: 900 }, provider);
  const w = await api('POST', `/provider/bookings/${b2}/payment-cancel`, {}, provider);
  assert.equal(w.status, 200);
  assert.equal(w.body.data.payment, null);
  assert.equal((await pay(b2)).status, 409);
  await api('POST', `/provider/bookings/${b2}/payment-request`, { amount: 1200 }, provider);
  const cash = await api('POST', `/provider/bookings/${b2}/payment-cash`, {}, provider);
  assert.equal(cash.status, 200);
  assert.deepEqual([cash.body.data.payment.method, cash.body.data.payment.platform_fee, cash.body.data.payment.amount], ['cash', 0, 1200]);
});

test('Y6 admin payments: totals add up; only admins', async () => {
  assert.equal((await api('GET', '/admin/payments', null, me)).status, 403);
  const r = await api('GET', '/admin/payments?limit=100', null, admin);
  assert.equal(r.status, 200);
  const d = r.body.data;
  assert.equal(d.mode, 'sandbox');
  assert.equal(d.fee_percent, 10);
  assert.ok(d.results.some(p => p.booking_id === b1 && p.method === 'easypaisa'));
  const [[sum]] = await pool.query("SELECT SUM(amount) AS t, SUM(platform_fee) AS f FROM payments WHERE status = 'paid'");
  assert.equal(d.totals.paid_total, Number(sum.t));
  assert.equal(d.totals.fees_total, Number(sum.f));
  assert.equal(d.totals.online_total + d.totals.cash_total, d.totals.paid_total);
  assert.equal((await api('GET', '/admin/payments?status=lost', null, admin)).status, 400);
});

test('Y7 the database refuses a paid row without a method, and a cash row with a fee', async () => {
  await assert.rejects(pool.query("UPDATE payments SET status = 'paid', method = NULL WHERE booking_id = ?", [b2]), /chk_payments_paid/);
  await assert.rejects(pool.query('UPDATE payments SET platform_fee = 10 WHERE booking_id = ?', [b2]), /chk_payments_cash/);
  await assert.rejects(pool.query('DELETE FROM payments WHERE booking_id = ?', [b2]), /DELETE command denied/);
});

test('Y8 online payment switched off (default on the live server): clear message', async () => {
  const gw = require('../src/utils/payment-gateway');
  const saved = { mode: process.env.PAYMENT_MODE, env: process.env.NODE_ENV };
  try {
    delete process.env.PAYMENT_MODE;
    process.env.NODE_ENV = 'production';
    assert.equal(gw.mode(), 'off');
    await assert.rejects(gw.charge({ method: 'jazzcash', wallet: '03001234567', otp: '123456', amount: 100 }), /not available yet/);
    process.env.PAYMENT_MODE = 'sandbox';                 // even if someone sets sandbox on the live server
    assert.equal(gw.mode(), 'off');
  } finally { process.env.PAYMENT_MODE = saved.mode; process.env.NODE_ENV = saved.env; }
  assert.equal(gw.mode(), 'sandbox');
});

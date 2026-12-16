// backend/test/search-admin.test.js
// Automated tests for search, public provider pages and admin decisions
// (approve, reject, suspend, reactivate). Run with: npm test
// Uses the demo data. A fresh test provider (t6.…@example.test) is
// registered and deleted at the end.

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sentInTests } = require('../src/utils/email');
const { call, loginAs, TEST_ADMIN, ensureTestAdmin } = require('./helpers');

const RUN = Date.now();
const EMAIL = `t6.provider.${RUN}@example.test`;
const PASSWORD = 'Strong-pass-2026';
let server, base, admin, consumer, me, myProviderId, myUserId;
const api = (method, p, body, cookie) => call(base, method, p, body, cookie);
const names = (r) => r.body.data.results.map(x => x.full_name);
const catId = async (name) => (await pool.query('SELECT category_id FROM categories WHERE name = ?', [name]))[0][0].category_id;
const providerIdOf = async (email) => (await pool.query(
  'SELECT pp.provider_id FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id WHERE u.email = ?', [email]))[0][0].provider_id;

before(async () => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await ensureTestAdmin();
  admin = await loginAs(base, TEST_ADMIN.email, TEST_ADMIN.password);
  consumer = await loginAs(base, 'demo.consumer1@example.com', process.env.DEMO_PASSWORD);
});

after(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE 't6.%@example.test'");
  server.close();
  await pool.end();
});

// --- search: who appears --------------------------------------------------
test('S1 Bahawalpur: only approved, active providers (pending and suspended hidden)', async () => {
  const r = await api('GET', '/search?city=Bahawalpur');
  assert.equal(r.status, 200);
  assert.deepEqual(names(r).sort(), ['Bilal Ahmed (Demo)', 'Imran Hussain (Demo)']);
  assert.equal(r.body.data.total, 2);
});

test('S2 Multan: the plumber appears once although he has 2 listings; the rejected painter is hidden', async () => {
  const r = await api('GET', '/search?city=Multan');
  assert.deepEqual(names(r), ['Imran Hussain (Demo)']);
  assert.equal(r.body.data.total, 1);
});

test('S3 category: a main category includes its subcategories', async () => {
  assert.deepEqual(names(await api('GET', `/search?category=${await catId('Plumbing')}`)), ['Imran Hussain (Demo)']);
  assert.deepEqual(names(await api('GET', `/search?category=${await catId('Plumber')}`)), ['Imran Hussain (Demo)']);
  assert.deepEqual(names(await api('GET', `/search?category=${await catId('Electrical Services')}`)), ['Bilal Ahmed (Demo)']);
});

test('S4 keyword search looks in names, listing titles, descriptions and services', async () => {
  assert.deepEqual(names(await api('GET', '/search?q=wiring')), ['Bilal Ahmed (Demo)']);
  assert.deepEqual(names(await api('GET', '/search?q=geyser')), ['Imran Hussain (Demo)']);
  assert.deepEqual(names(await api('GET', '/search?q=tuition')), ['Sana Iqbal (Demo)']);
  assert.deepEqual(names(await api('GET', '/search?q=Sana')), ['Sana Iqbal (Demo)']);
});

test('S5 no match gives an empty list and total 0 (not an error)', async () => {
  const r = await api('GET', `/search?category=${await catId('Plumber')}&city=Lahore`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.data.results, []);
  assert.equal(r.body.data.total, 0);
});

test('S6 pages: each provider exactly once across pages, with a correct total', async () => {
  const seen = [];
  const first = await api('GET', '/search?limit=1&page=1&sort=experience');
  assert.equal(first.body.data.total, 3);   // Bilal, Imran, Sana
  assert.equal(first.body.data.pages, 3);
  for (let page = 1; page <= 3; page++) seen.push(...names(await api('GET', `/search?limit=1&page=${page}&sort=experience`)));
  assert.equal(new Set(seen).size, 3);
  assert.deepEqual(seen, ['Bilal Ahmed (Demo)', 'Imran Hussain (Demo)', 'Sana Iqbal (Demo)']); // 8, 6, 4 years
});

test('S7 price_from is the lowest price of matching listings; sort by price works', async () => {
  const r = await api('GET', '/search?city=Bahawalpur&sort=price_low');
  assert.deepEqual(r.body.data.results.map(x => [x.full_name, x.price_from]),
    [['Bilal Ahmed (Demo)', 800], ['Imran Hussain (Demo)', 1000]]);
});

test('S8 "%" and "_" are searched as plain characters', async () => {
  assert.equal((await api('GET', '/search?q=%25')).body.data.total, 0);
  assert.equal((await api('GET', '/search?q=_')).body.data.total, 0);
});

test('S9 bad search values are refused clearly', async () => {
  for (const qs of ['city=Dubai', 'page=0', 'limit=100', 'sort=cheap', 'category=abc']) {
    assert.equal((await api('GET', `/search?${qs}`)).status, 400, qs);
  }
});

// --- public provider page --------------------------------------------------------
test('P1 public profile shows services, cities and prices, but no email, phone or CNIC', async () => {
  const r = await api('GET', `/providers/${await providerIdOf('demo.plumber@example.com')}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.listings.length, 2);
  assert.deepEqual(r.body.data.service_areas, ['Bahawalpur', 'Multan']);
  const text = JSON.stringify(r.body);
  for (const secret of ['@example.com', '03000000004', '00000-0000002-0', 'password']) assert.equal(text.includes(secret), false, secret);
});

test('P2 pending, rejected, suspended and unknown providers give 404', async () => {
  for (const email of ['demo.acrepair@example.com', 'demo.painter@example.com', 'demo.carpenter@example.com']) {
    assert.equal((await api('GET', `/providers/${await providerIdOf(email)}`)).status, 404, email);
  }
  assert.equal((await api('GET', '/providers/999999')).status, 404);
});

// --- admin protection and lists ------------------------------------------------------
test('A1 admin provider and user pages refuse consumers', async () => {
  assert.equal((await api('GET', '/admin/providers', null, consumer)).status, 403);
  assert.equal((await api('POST', '/admin/users/1/suspend', { reason: 'Trying to hack this' }, consumer)).status, 403);
});

test('A2 admin lists pending providers first and sees the CNIC on the detail page', async () => {
  const pending = await api('GET', '/admin/providers?status=pending', null, admin);
  assert.ok(names(pending).includes('Kashif Mehmood (Demo)'));
  const kashif = pending.body.data.results.find(p => p.full_name === 'Kashif Mehmood (Demo)');
  const detail = await api('GET', `/admin/providers/${kashif.provider_id}`, null, admin);
  assert.equal(detail.body.data.cnic, '00000-0000004-0');
  assert.equal(detail.body.data.status, 'pending');
});

// --- the core journey ---------------------------------------------------------------
test('A3 journey: a new provider sets up, is hidden, gets approved, then appears', async () => {
  await api('POST', '/auth/register/provider', { full_name: 'Zz Test Journey', email: EMAIL, password: PASSWORD,
    phone: '03001234567', city: 'Lodhran', cnic: '99999-9999996-6', experience_years: 1 });
  const token = [...sentInTests].reverse().find(e => e.to === EMAIL).text.match(/token=([0-9a-f]{64})/)[1];
  await api('POST', '/auth/verify-email', { token });
  me = await loginAs(base, EMAIL, PASSWORD);
  const cat = await catId('Laptop & PC Repair');
  await api('PUT', '/provider/categories', { category_ids: [cat], primary_id: cat }, me);
  await api('PUT', '/provider/service-areas', { cities: ['Lodhran'] }, me);
  await api('POST', '/provider/listings', { category_id: cat, title: 'Laptop repair at home', price_min: 1500, price_max: 4000 }, me);
  myProviderId = await providerIdOf(EMAIL);
  [[{ user_id: myUserId }]] = await pool.query('SELECT user_id FROM users WHERE email = ?', [EMAIL]);

  // pending: not public
  assert.equal((await api('GET', '/search?city=Lodhran')).body.data.total, 0);
  assert.equal((await api('GET', `/providers/${myProviderId}`)).status, 404);

  // admin approves
  const approved = await api('POST', `/admin/providers/${myProviderId}/approve`, null, admin);
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.status, 'approved');
  assert.equal(approved.body.data.decided_by, 'Automated Tests Admin');

  // now public
  assert.deepEqual(names(await api('GET', '/search?city=Lodhran')), ['Zz Test Journey']);
  assert.equal((await api('GET', `/providers/${myProviderId}`)).status, 200);
});

test('A4 the approval wrote an audit line and a notification', async () => {
  const [[log]] = await pool.query(
    "SELECT action FROM admin_audit_log WHERE target_type = 'provider' AND target_id = ? ORDER BY log_id DESC LIMIT 1", [myProviderId]);
  assert.equal(log.action, 'approve_provider');
  const [[note]] = await pool.query('SELECT type, message FROM notifications WHERE user_id = ? ORDER BY notification_id DESC LIMIT 1', [myUserId]);
  assert.equal(note.type, 'approval');
  assert.match(note.message, /approved/);
});

test('A5 deciding twice is refused', async () => {
  const again = await api('POST', `/admin/providers/${myProviderId}/approve`, null, admin);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'NOT_PENDING');
});

test('A6 suspend: logged out at once, gone from search; reactivate: back again', async () => {
  const noReason = await api('POST', `/admin/users/${myUserId}/suspend`, {}, admin);
  assert.equal(noReason.status, 400);
  const s = await api('POST', `/admin/users/${myUserId}/suspend`, { reason: 'Customer complaints under review' }, admin);
  assert.equal(s.status, 200);
  assert.equal((await api('GET', '/auth/me', null, me)).status, 403);           // session ended
  assert.equal((await api('GET', '/search?city=Lodhran')).body.data.total, 0);  // hidden
  assert.equal((await api('POST', `/admin/users/${myUserId}/suspend`, { reason: 'Customer complaints under review' }, admin)).status, 409);
  const r = await api('POST', `/admin/users/${myUserId}/reactivate`, {}, admin);
  assert.equal(r.status, 200);
  assert.equal((await api('GET', '/search?city=Lodhran')).body.data.total, 1);
  const [actions] = await pool.query(
    "SELECT action FROM admin_audit_log WHERE target_type = 'user' AND target_id = ? ORDER BY log_id", [myUserId]);
  assert.deepEqual(actions.map(a => a.action).slice(-2), ['suspend_user', 'reactivate_user']);
});

test('A7 reject needs a real reason; the provider sees it and can resubmit', async () => {
  // put the test provider back to pending for this test
  await pool.query("UPDATE provider_profiles SET status = 'pending', approved_by = NULL, reviewed_at = NULL WHERE provider_id = ?", [myProviderId]);
  assert.equal((await api('POST', `/admin/providers/${myProviderId}/reject`, { reason: 'no' }, admin)).status, 400);
  const r = await api('POST', `/admin/providers/${myProviderId}/reject`, { reason: 'Please add photos of your recent work.' }, admin);
  assert.equal(r.status, 200);
  me = await loginAs(base, EMAIL, PASSWORD);
  const mine = await api('GET', '/auth/me', null, me);
  assert.equal(mine.body.data.provider_status, 'rejected');
  assert.equal(mine.body.data.rejection_reason, 'Please add photos of your recent work.');
  assert.equal((await api('GET', '/search?city=Lodhran')).body.data.total, 0);
  assert.equal((await api('POST', '/provider/profile/resubmit', null, me)).status, 200);
  const list = await api('GET', '/admin/providers?status=pending', null, admin);
  assert.ok(names(list).includes('Zz Test Journey'));
});

test('A8 admins cannot be suspended; the users list filters by role', async () => {
  const [[{ user_id: adminId }]] = await pool.query('SELECT user_id FROM users WHERE email = ?', [TEST_ADMIN.email]);
  assert.equal((await api('POST', `/admin/users/${adminId}/suspend`, { reason: 'Testing admin protection' }, admin)).status, 403);
  const providers = await api('GET', '/admin/users?role=provider', null, admin);
  assert.ok(providers.body.data.results.every(u => u.role === 'provider'));
  assert.ok(providers.body.data.total >= 6);
});

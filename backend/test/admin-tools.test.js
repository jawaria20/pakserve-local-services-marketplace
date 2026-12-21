// backend/test/admin-tools.test.js
// Automated tests for Module 13: admin listing moderation, the booking
// date filter, admin category management, and "My account" for users.
// Run with: npm test
// Everything a test changes is put back at the end, so the demo data
// stays the same. (Audit lines stay: the app can never delete them, D8.)

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sentInTests } = require('../src/utils/email');
const { call, cookieFrom, loginAs, TEST_ADMIN, ensureTestAdmin } = require('./helpers');

const EMAIL = `t13.consumer.${Date.now()}@example.test`;
const PASSWORD = 'Strong-pass-2026';
const NEW_PASSWORD = 'Newer-pass-2027';
let server, base, admin, plumber, me, consumerUserId;
let listingId, plumberId, newCategoryId;
const api = (method, p, body, cookie) => call(base, method, p, body, cookie);

before(async () => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await ensureTestAdmin();
  admin = await loginAs(base, TEST_ADMIN.email, TEST_ADMIN.password);
  plumber = await loginAs(base, 'demo.plumber@example.com', process.env.DEMO_PASSWORD);
  [[{ listing_id: listingId, provider_id: plumberId }]] = await pool.query(
    `SELECT sl.listing_id, sl.provider_id FROM service_listings sl JOIN provider_profiles pp ON pp.provider_id = sl.provider_id
     JOIN users u ON u.user_id = pp.user_id WHERE u.email = 'demo.plumber@example.com' AND sl.is_active = TRUE ORDER BY sl.listing_id LIMIT 1`);
  await api('POST', '/auth/register/consumer', { full_name: 'Test Consumer Thirteen', email: EMAIL, password: PASSWORD, phone: '03001313131', city: 'Bahawalpur' });
  const token = [...sentInTests].reverse().find(e => e.to === EMAIL).text.match(/token=([0-9a-f]{64})/)[1];
  await api('POST', '/auth/verify-email', { token });
  me = await loginAs(base, EMAIL, PASSWORD);
  [[{ user_id: consumerUserId }]] = await pool.query('SELECT user_id FROM users WHERE email = ?', [EMAIL]);
});

after(async () => {
  // Put the plumber's listing back exactly as it was
  await pool.query('UPDATE service_listings SET admin_hidden = FALSE, admin_hidden_reason = NULL, is_active = TRUE WHERE listing_id = ?', [listingId]);
  const [[{ user_id: plumberUser }]] = await pool.query('SELECT user_id FROM provider_profiles WHERE provider_id = ?', [plumberId]);
  await pool.query("DELETE FROM notifications WHERE user_id = ? AND type = 'account_status' AND (message LIKE '%took your service%' OR message LIKE '%is back on the site%')", [plumberUser]);
  if (newCategoryId) await pool.query('DELETE FROM categories WHERE category_id = ?', [newCategoryId]);
  await pool.query('DELETE FROM users WHERE email = ?', [EMAIL]);
  server.close();
  await pool.end();
});

const isPublic = async () => {
  const r = await api('GET', `/providers/${plumberId}`);
  return r.body.data.listings.some(l => l.listing_id === listingId);
};

// --- listing moderation (FR-ADMIN-04) ---------------------------------------------
test('M1 admin listings: only admins; filters live / hidden; search by text', async () => {
  assert.equal((await api('GET', '/admin/listings')).status, 401);
  assert.equal((await api('GET', '/admin/listings', null, me)).status, 403);
  const all = await api('GET', '/admin/listings?limit=100', null, admin);
  assert.equal(all.status, 200);
  assert.ok(all.body.data.results.some(l => l.listing_id === listingId));
  const live = await api('GET', '/admin/listings?status=live&limit=100', null, admin);
  assert.ok(live.body.data.results.every(l => l.is_active && !l.admin_hidden && l.provider_status === 'approved'));
  const bad = await api('GET', '/admin/listings?status=deleted', null, admin);
  assert.equal(bad.status, 400);
  const found = await api('GET', `/admin/listings?q=${encodeURIComponent('%')}`, null, admin);
  assert.equal(found.status, 200);
  assert.equal(found.body.data.total, 0);          // % is plain text, not a wildcard
});

test('M2 hide needs a real reason; hidden listing leaves the public profile; provider is told; audited', async () => {
  assert.equal(await isPublic(), true);
  const short = await api('POST', `/admin/listings/${listingId}/hide`, { reason: 'bad' }, admin);
  assert.equal(short.status, 400);
  const r = await api('POST', `/admin/listings/${listingId}/hide`, { reason: 'Price range looks wrong, please correct it' }, admin);
  assert.equal(r.status, 200);
  assert.equal(await isPublic(), false);
  const again = await api('POST', `/admin/listings/${listingId}/hide`, { reason: 'Price range looks wrong, please correct it' }, admin);
  assert.equal(again.status, 409);
  const notes = (await api('GET', '/notifications', null, plumber)).body.data.results;
  assert.ok(notes.some(n => n.message.includes('took your service')));
  const [log] = await pool.query("SELECT * FROM admin_audit_log WHERE action = 'hide_listing' AND target_id = ? ORDER BY log_id DESC LIMIT 1", [listingId]);
  assert.equal(log[0].target_type, 'listing');
  const hidden = await api('GET', '/admin/listings?status=hidden', null, admin);
  assert.ok(hidden.body.data.results.some(l => l.listing_id === listingId && l.admin_hidden_reason.startsWith('Price range')));
});

test('M3 provider cannot switch a hidden listing back on, but sees why', async () => {
  const r = await api('PATCH', `/provider/listings/${listingId}`, { is_active: true }, plumber);
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'HIDDEN_BY_ADMIN');
  const mine = (await api('GET', '/provider/listings', null, plumber)).body.data;
  const l = mine.find(x => x.listing_id === listingId);
  assert.equal(l.admin_hidden, true);
  assert.equal(l.is_active, false);
  // editing the price is still allowed (so they can fix the problem)
  const edit = await api('PATCH', `/provider/listings/${listingId}`, { title: l.title }, plumber);
  assert.equal(edit.status, 200);
});

test('M4 admin shows it again: back on the public profile; provider told', async () => {
  const r = await api('POST', `/admin/listings/${listingId}/unhide`, {}, admin);
  assert.equal(r.status, 200);
  assert.equal(await isPublic(), true);
  assert.equal((await api('POST', `/admin/listings/${listingId}/unhide`, {}, admin)).status, 409);
  assert.equal((await api('POST', '/admin/listings/999999/hide', { reason: 'This listing does not exist' }, admin)).status, 404);
});

// --- booking date filter (FR-ADMIN-05) --------------------------------------------
test('M5 admin bookings by date: from / to are inclusive days; bad dates refused', async () => {
  const all = (await api('GET', '/admin/bookings?limit=100', null, admin)).body.data;
  const wide = await api('GET', '/admin/bookings?from=2000-01-01&to=2100-12-31&limit=100', null, admin);
  assert.equal(wide.status, 200);
  assert.equal(wide.body.data.total, all.total);
  const none = await api('GET', '/admin/bookings?from=2000-01-01&to=2000-01-02', null, admin);
  assert.equal(none.body.data.total, 0);
  if (all.results.length) {
    const day = all.results[0].preferred_datetime.slice(0, 10);
    const one = await api('GET', `/admin/bookings?from=${day}&to=${day}&limit=100`, null, admin);
    assert.ok(one.body.data.results.length >= 1);
    assert.ok(one.body.data.results.every(b => b.preferred_datetime.slice(0, 10) === day));
  }
  assert.equal((await api('GET', '/admin/bookings?from=22-12-2026', null, admin)).status, 400);
  assert.equal((await api('GET', '/admin/bookings?from=2026-12-22&to=2026-12-01', null, admin)).status, 400);
});

// --- categories page (FR-ADMIN-07, API from Module 4) -----------------------------
test('M6 admin adds a subcategory, renames it and switches it off', async () => {
  const cats = (await api('GET', '/admin/categories', null, admin)).body.data;
  const parent = cats[0];
  const add = await api('POST', '/admin/categories', { name: 'Test Sub Thirteen', parent_id: parent.category_id }, admin);
  assert.equal(add.status, 201);
  newCategoryId = add.body.data.category_id;
  const dup = await api('POST', '/admin/categories', { name: 'Test Sub Thirteen', parent_id: parent.category_id }, admin);
  assert.equal(dup.status, 409);
  const ren = await api('PATCH', `/admin/categories/${newCategoryId}`, { name: 'Test Sub Thirteen B' }, admin);
  assert.equal(ren.status, 200);
  const off = await api('PATCH', `/admin/categories/${newCategoryId}`, { is_active: false, reason: 'Testing switch off' }, admin);
  assert.equal(off.body.data.is_active, 0);
  const pub = (await api('GET', '/categories')).body.data;
  assert.ok(!pub.flatMap(p => p.subcategories).some(s => s.category_id === newCategoryId));
});

// --- My account (FR-AUTH-08) ------------------------------------------------------
test('M7 a user updates name, mobile and city; bad values refused; email cannot change', async () => {
  assert.equal((await api('PATCH', '/auth/me', { city: 'Multan' })).status, 401);
  const r = await api('PATCH', '/auth/me', { full_name: 'Test Consumer 13', phone: '03111313131', city: 'Multan', email: 'other@example.test' }, me);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.full_name, 'Test Consumer 13');
  assert.equal(r.body.data.city, 'Multan');
  assert.equal(r.body.data.email, EMAIL);
  const bad = await api('PATCH', '/auth/me', { phone: '12345', city: 'Atlantis' }, me);
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.details.phone && bad.body.error.details.city);
  assert.equal((await api('PATCH', '/auth/me', {}, me)).status, 400);
});

test('M8 change password: needs the current one; other sessions end; new password works', async () => {
  const other = await loginAs(base, EMAIL, PASSWORD);          // a second device
  const wrong = await api('POST', '/auth/change-password', { current_password: 'Not-the-one-1', new_password: NEW_PASSWORD }, me);
  assert.equal(wrong.status, 400);
  assert.ok(wrong.body.error.details.current_password);
  const weak = await api('POST', '/auth/change-password', { current_password: PASSWORD, new_password: 'short' }, me);
  assert.equal(weak.status, 400);
  const same = await api('POST', '/auth/change-password', { current_password: PASSWORD, new_password: PASSWORD }, me);
  assert.equal(same.status, 400);
  const ok = await api('POST', '/auth/change-password', { current_password: PASSWORD, new_password: NEW_PASSWORD }, me);
  assert.equal(ok.status, 200);
  const fresh = cookieFrom(ok.setCookie);
  assert.equal((await api('GET', '/auth/me', null, fresh)).status, 200);     // this device stays in
  assert.equal((await api('GET', '/auth/me', null, other)).status, 401);     // the other device is out
  assert.equal((await api('POST', '/auth/login', { email: EMAIL, password: PASSWORD })).status, 401);
  assert.equal((await api('POST', '/auth/login', { email: EMAIL, password: NEW_PASSWORD })).status, 200);
  const [[row]] = await pool.query('SELECT password_hash FROM users WHERE user_id = ?', [consumerUserId]);
  assert.ok(row.password_hash.startsWith('$2'));                              // stored hashed, never plain
});

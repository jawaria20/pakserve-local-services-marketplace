// backend/test/profile-v2.test.js
// Automated tests for the professional provider profile (migration 002):
// opening hours, online status, shop, skills, photos, completeness, reports, booking budget.
// Run with: npm test

process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sentInTests } = require('../src/utils/email');
const { UPLOAD_ROOT } = require('../src/middleware/upload');
const { openStatus } = require('../src/utils/hours');
const { call, loginAs, TEST_ADMIN, ensureTestAdmin } = require('./helpers');

const RUN = Date.now();
const EMAIL = `t10.provider.${RUN}@example.test`;
const PASSWORD = 'Strong-pass-2026';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let server, base, me, admin, consumer, providerId, electricalId, plumbingSkill, electricalSkills;
const api = (method, p, body, cookie) => call(base, method, p, body, cookie);
const uploaded = [];

async function upload(p, cookie, fields = {}) {
  const form = new FormData();
  form.append('image', new Blob([PNG], { type: 'image/png' }), 'photo.png');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const res = await fetch(base + p, { method: 'POST', headers: { Cookie: cookie }, body: form });
  const body = await res.json();
  const url = body.data && (body.data.url || body.data.photo_url);
  if (url) uploaded.push(url);
  return { status: res.status, body };
}
const fileExists = (url) => fs.existsSync(path.join(UPLOAD_ROOT, url.replace('/uploads/', '')));
// Files are deleted in the background, so wait up to 1 second for one to disappear
async function fileGone(url) {
  for (let i = 0; i < 20; i++) { if (!fileExists(url)) return true; await new Promise(r => setTimeout(r, 50)); }
  return false;
}

before(async () => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await ensureTestAdmin();
  admin = await loginAs(base, TEST_ADMIN.email, TEST_ADMIN.password);
  consumer = await loginAs(base, 'demo.consumer1@example.com', process.env.DEMO_PASSWORD);

  // A new provider: register, verify, choose an electrical service, add a listing, get approved
  const cnic = `9${String(RUN).slice(-4)}-${String(RUN).slice(-7)}-7`;
  const reg = await api('POST', '/auth/register/provider', { full_name: 'Zz Profile Tester', email: EMAIL, password: PASSWORD,
    phone: '03001234560', city: 'Bahawalpur', cnic, experience_years: 5 });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const token = [...sentInTests].reverse().find(e => e.to === EMAIL).text.match(/token=([0-9a-f]{64})/)[1];
  await api('POST', '/auth/verify-email', { token });
  me = await loginAs(base, EMAIL, PASSWORD);
  [[{ category_id: electricalId }]] = await pool.query("SELECT category_id FROM categories WHERE name = 'Electrician (Wiring & Fittings)'");
  await api('PUT', '/provider/categories', { category_ids: [electricalId], primary_id: electricalId }, me);
  await api('PUT', '/provider/service-areas', { cities: ['Bahawalpur'] }, me);
  await api('POST', '/provider/listings', { category_id: electricalId, title: 'House wiring and repair', price_min: 1500, price_max: 6000 }, me);
  [[{ provider_id: providerId }]] = await pool.query(
    'SELECT pp.provider_id FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id WHERE u.email = ?', [EMAIL]);
  const ok = await api('POST', `/admin/providers/${providerId}/approve`, null, admin);
  assert.equal(ok.status, 200);
});

after(async () => {
  for (const url of uploaded) fs.rmSync(path.join(UPLOAD_ROOT, url.replace('/uploads/', '')), { force: true });
  await pool.query("DELETE FROM users WHERE email LIKE 't10.%@example.test'");
  server.close();
  await pool.end();
});

// ---------------------------------------------------------------- opening hours maths
test('H1 open now / closes / opens next, in Pakistan time (UTC+5)', () => {
  const hours = [{ day: 1, open: '09:00', close: '20:00' }, { day: 2, open: '09:00', close: '20:00' }, { day: 6, open: '10:00', close: '14:00' }];
  // Monday 2026-12-21 10:30 in Pakistan = 05:30 UTC
  assert.deepEqual(openStatus(hours, new Date('2026-12-21T05:30:00Z')), { open_now: true, closes_at: '20:00', opens_next: null });
  // Monday 08:00 in Pakistan: opens later today
  assert.deepEqual(openStatus(hours, new Date('2026-12-21T03:00:00Z')).opens_next, { day: 1, day_name: 'today', time: '09:00' });
  // Monday 20:00 exactly: closed (closing time is not included), opens tomorrow
  assert.deepEqual(openStatus(hours, new Date('2026-12-21T15:00:00Z')), { open_now: false, closes_at: null, opens_next: { day: 2, day_name: 'tomorrow', time: '09:00' } });
  // Tuesday night: next is Saturday
  assert.equal(openStatus(hours, new Date('2026-12-22T17:00:00Z')).opens_next.day_name, 'Saturday');
  // Sunday 23:30 UTC is already Monday 04:30 in Pakistan
  assert.equal(openStatus(hours, new Date('2026-12-20T23:30:00Z')).opens_next.day_name, 'today');
  // No hours set: unknown
  assert.deepEqual(openStatus([]), { open_now: null, closes_at: null, opens_next: null });
});

// ---------------------------------------------------------------- profile fields
test('V1 new profile fields save and come back', async () => {
  const r = await api('PATCH', '/provider/profile', {
    has_shop: true, shop_name: 'Zz Electric Works', shop_area: 'Model Town, Bahawalpur', service_mode: 'both',
    visit_fee: 500, warranty_days: 30, emergency_service: true, languages: ['Urdu', 'Saraiki', 'Urdu'],
    other_skills: 'Doorbell fitting', price_negotiable: true }, me);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = r.body.data;
  assert.equal(p.shop_name, 'Zz Electric Works');
  assert.equal(p.service_mode, 'both');
  assert.equal(p.visit_fee, 500);
  assert.equal(p.warranty_days, 30);
  assert.equal(p.emergency_service, true);
  assert.deepEqual(p.languages, ['Urdu', 'Saraiki']);   // repeats ignored
});

test('V2 bad values are refused clearly', async () => {
  for (const [body, field] of [[{ visit_fee: -1 }, 'visit_fee'], [{ warranty_days: 400 }, 'warranty_days'], [{ languages: ['Klingon'] }, 'languages[0]'],
    [{ service_mode: 'online' }, 'service_mode'], [{ has_shop: 'yes' }, 'has_shop'], [{}, null]]) {
    const r = await api('PATCH', '/provider/profile', body, me);
    assert.equal(r.status, 400, JSON.stringify(body));
    if (field) assert.ok(r.body.error.details[field], `${field} explained: ${JSON.stringify(r.body.error.details)}`);
  }
});

test('V3 shop rules: no shop means no shop name, and home visits only', async () => {
  const off = await api('PATCH', '/provider/profile', { has_shop: false }, me);
  assert.equal(off.status, 200);
  assert.equal(off.body.data.shop_name, null);
  assert.equal(off.body.data.service_mode, 'home');
  assert.equal((await api('PATCH', '/provider/profile', { shop_name: 'Ghost Shop' }, me)).status, 400);
  assert.equal((await api('PATCH', '/provider/profile', { service_mode: 'shop' }, me)).status, 400);
  const on = await api('PATCH', '/provider/profile', { has_shop: true, shop_name: 'Zz Electric Works', shop_area: 'Model Town', service_mode: 'both' }, me);
  assert.equal(on.status, 200);
});

// ---------------------------------------------------------------- hours
test('W1 weekly hours: save, replace, refuse mistakes', async () => {
  const set = await api('PUT', '/provider/hours', { hours: [
    { day: 1, open: '09:00', close: '20:00' }, { day: 2, open: '09:00', close: '20:00' }, { day: 6, open: '10:00', close: '14:00' }] }, me);
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.deepEqual(set.body.data.map(h => h.day), [1, 2, 6]);
  assert.equal((await api('PUT', '/provider/hours', { hours: [{ day: 1, open: '09:00', close: '20:00' }, { day: 1, open: '10:00', close: '11:00' }] }, me)).status, 400, 'same day twice');
  assert.equal((await api('PUT', '/provider/hours', { hours: [{ day: 3, open: '20:00', close: '09:00' }] }, me)).status, 400, 'closes before it opens');
  assert.equal((await api('PUT', '/provider/hours', { hours: [{ day: 8, open: '09:00', close: '10:00' }] }, me)).status, 400, 'day 8');
  assert.equal((await api('PUT', '/provider/hours', { hours: [{ day: 3, open: '9am', close: '5pm' }] }, me)).status, 400, 'bad time format');
  // A failed save changed nothing
  assert.equal((await api('GET', '/provider/profile', null, me)).body.data.hours.length, 3);
});

// ---------------------------------------------------------------- skills
test('K1 skills list is public and grouped by main category', async () => {
  const r = await api('GET', '/skills');
  assert.equal(r.status, 200);
  assert.equal(r.body.data.length, 10);
  const electrical = r.body.data.find(g => g.name === 'Electrical Services');
  electricalSkills = electrical.skills.map(s => s.skill_id);
  assert.ok(electrical.skills.some(s => s.name === 'House wiring'));
  plumbingSkill = r.body.data.find(g => g.name === 'Plumbing').skills[0].skill_id;
  const one = await api('GET', `/skills?category_id=${electrical.category_id}`);
  assert.deepEqual(one.body.data.map(g => g.name), ['Electrical Services']);
});

test('K2 a provider can only tick skills of their own services', async () => {
  const ok = await api('PUT', '/provider/skills', { skill_ids: [electricalSkills[0], electricalSkills[1], electricalSkills[0]] }, me);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.data.length, 2);   // the repeat was ignored
  const wrong = await api('PUT', '/provider/skills', { skill_ids: [electricalSkills[0], plumbingSkill] }, me);
  assert.equal(wrong.status, 400);
  assert.equal((await api('GET', '/provider/profile', null, me)).body.data.skills.length, 2, 'nothing changed');
});

// ---------------------------------------------------------------- photos
test('F1 profile photo: upload, replace (old file deleted), remove', async () => {
  const first = await upload('/provider/photo', me);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const firstUrl = first.body.data.photo_url;
  assert.ok(fileExists(firstUrl));
  const second = await upload('/provider/photo', me);
  assert.equal(second.status, 200);
  assert.ok(await fileGone(firstUrl), 'the old photo file is deleted');
  assert.equal((await api('GET', '/provider/profile', null, me)).body.data.photo_url, second.body.data.photo_url);
  const gone = await api('DELETE', '/provider/photo', null, me);
  assert.equal(gone.status, 200);
  assert.ok(await fileGone(second.body.data.photo_url));
  assert.equal((await api('DELETE', '/provider/photo', null, me)).status, 404);
  const again = await upload('/provider/photo', me);   // keep one for the next tests
  assert.equal(again.status, 200);
});

test('F2 shop photos: only with a shop, and at most 3', async () => {
  await api('PATCH', '/provider/profile', { has_shop: false }, me);
  assert.equal((await upload('/provider/portfolio', me, { photo_type: 'shop' })).status, 400, 'no shop yet');
  await api('PATCH', '/provider/profile', { has_shop: true, shop_name: 'Zz Electric Works', shop_area: 'Model Town', service_mode: 'both' }, me);
  for (let i = 0; i < 3; i++) assert.equal((await upload('/provider/portfolio', me, { photo_type: 'shop', caption: `Shop ${i + 1}` })).status, 201);
  assert.equal((await upload('/provider/portfolio', me, { photo_type: 'shop' })).status, 409, '4th shop photo');
  assert.equal((await upload('/provider/portfolio', me, { photo_type: 'work', caption: 'DB box' })).status, 201, 'work photos still allowed');
  assert.equal((await upload('/provider/portfolio', me, { photo_type: 'selfie' })).status, 400, 'unknown type');
});

// ---------------------------------------------------------------- completeness
test('C1 profile completeness counts what is done and lists what is missing', async () => {
  let p = (await api('GET', '/provider/profile', null, me)).body.data;
  const missing = p.completeness.missing.map(m => m.key);
  assert.deepEqual(missing, ['about'], JSON.stringify(p.completeness));
  assert.ok(p.completeness.percent >= 85 && p.completeness.percent < 100);
  await api('PATCH', '/provider/profile', { description: 'Licensed electrician for house wiring, DB boxes and fault finding in Bahawalpur.' }, me);
  p = (await api('GET', '/provider/profile', null, me)).body.data;
  assert.equal(p.completeness.percent, 100);
});

// ---------------------------------------------------------------- public profile
test('U1 public profile shows the new details, but nothing private', async () => {
  const r = await api('GET', `/providers/${providerId}`);
  assert.equal(r.status, 200);
  const p = r.body.data;
  assert.ok(p.photo_url.startsWith('/uploads/'));
  assert.deepEqual(p.shop, { name: 'Zz Electric Works', area: 'Model Town' });
  assert.equal(p.service_mode, 'both');
  assert.equal(p.visit_fee, 500);
  assert.equal(p.warranty_days, 30);
  assert.equal(p.emergency_service, true);
  assert.deepEqual(p.languages, ['Urdu', 'Saraiki']);
  assert.equal(p.skills.length, 2);
  assert.equal(p.hours.length, 3);
  assert.ok(typeof p.open_now === 'boolean');
  assert.equal(p.jobs_completed, 0);
  assert.equal(p.portfolio.filter(x => x.photo_type === 'shop').length, 3);
  const text = JSON.stringify(p);
  for (const secret of ['cnic', 'email', 'phone', 'password', 'last_seen_at', 'show_online']) assert.ok(!text.includes(`"${secret}"`), `${secret} is not public`);
});

test('U2 online: using the app marks the provider online; the privacy switch hides it', async () => {
  await pool.query('UPDATE users SET last_seen_at = NULL WHERE email = ?', [EMAIL]);
  let p = (await api('GET', `/providers/${providerId}`)).body.data;
  assert.equal(p.online, false);
  await api('GET', '/provider/profile', null, me);                         // the provider uses the app
  await new Promise(r => setTimeout(r, 100));
  p = (await api('GET', `/providers/${providerId}`)).body.data;
  assert.equal(p.online, true);
  assert.equal(p.last_seen_minutes, 0);
  await pool.query('UPDATE users SET last_seen_at = NOW() - INTERVAL 2 HOUR WHERE email = ?', [EMAIL]);
  p = (await api('GET', `/providers/${providerId}`)).body.data;
  assert.equal(p.online, false);
  assert.ok(p.last_seen_minutes >= 119, 'shows "active 2 hours ago"');
  await api('PATCH', '/provider/profile', { show_online: false }, me);   // also marks them active again
  p = (await api('GET', `/providers/${providerId}`)).body.data;
  assert.equal(p.online, false, 'hidden while switched off');
  assert.equal(p.last_seen_minutes, null, 'last seen hidden too');
  await api('PATCH', '/provider/profile', { show_online: true }, me);
});

test('U3 search results carry photo, online and open now', async () => {
  const r = await api('GET', '/search?city=Bahawalpur&q=Zz Profile');
  const me1 = r.body.data.results.find(x => x.provider_id === providerId);
  assert.ok(me1, 'found in search');
  assert.ok(me1.photo_url.startsWith('/uploads/'));
  assert.equal(typeof me1.online, 'boolean');
  assert.equal(typeof me1.open_now, 'boolean');
  const demo = (await api('GET', '/search?city=Lahore')).body.data.results[0];
  assert.ok('open_now' in demo && 'online' in demo);
});

// ---------------------------------------------------------------- reports
test('R1 report a profile: login needed, not yourself, once, with a real reason', async () => {
  assert.equal((await api('POST', `/providers/${providerId}/report`, { reason: 'spam' })).status, 401, 'guest');
  assert.equal((await api('POST', `/providers/${providerId}/report`, { reason: 'spam' }, me)).status, 400, 'own profile');
  assert.equal((await api('POST', `/providers/${providerId}/report`, { reason: 'i dont like' }, consumer)).status, 400, 'bad reason');
  const ok = await api('POST', `/providers/${providerId}/report`, { reason: 'wrong_information', details: 'Test: shop timing is wrong' }, consumer);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal((await api('POST', `/providers/${providerId}/report`, { reason: 'spam' }, consumer)).status, 409, 'already reported');
  const [[pending]] = await pool.query("SELECT pp.provider_id FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id WHERE pp.status = 'pending' LIMIT 1");
  assert.equal((await api('POST', `/providers/${pending.provider_id}/report`, { reason: 'spam' }, consumer)).status, 404, 'not a public profile');
});

test('R2 admin sees reports and resolves them once, with an audit line', async () => {
  assert.equal((await api('GET', '/admin/reports', null, consumer)).status, 403);
  const list = await api('GET', '/admin/reports?status=open', null, admin);
  const mine = list.body.data.find(r => r.provider_id === providerId);
  assert.ok(mine, 'listed');
  assert.equal(mine.reason, 'wrong_information');
  const done = await api('POST', `/admin/reports/${mine.report_id}/resolve`, { note: 'Asked the provider to fix his hours' }, admin);
  assert.equal(done.status, 200);
  assert.equal((await api('POST', `/admin/reports/${mine.report_id}/resolve`, null, admin)).status, 409, 'twice');
  assert.equal((await api('POST', '/admin/reports/999999/resolve', null, admin)).status, 404);
  const [[audit]] = await pool.query(
    "SELECT action, target_type, target_id, reason FROM admin_audit_log WHERE action = 'resolve_report' ORDER BY log_id DESC LIMIT 1");
  assert.deepEqual([audit.target_type, audit.target_id], ['provider', providerId]);
  assert.match(audit.reason, new RegExp(`^Report #${mine.report_id}: Asked`));
  // Once resolved, the same person may report again
  assert.equal((await api('POST', `/providers/${providerId}/report`, { reason: 'other' }, consumer)).status, 201);
});

// ---------------------------------------------------------------- booking budget
test('B1 a booking can carry the customer\'s budget (optional)', async () => {
  const [[listing]] = await pool.query('SELECT listing_id FROM service_listings WHERE provider_id = ? LIMIT 1', [providerId]);
  const when = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 16).replace('T', ' ');
  const bad = await api('POST', '/bookings', { listing_id: listing.listing_id, preferred_datetime: when, service_address: 'House 1, Test Street, Bahawalpur', budget: -5 }, consumer);
  assert.equal(bad.status, 400);
  const ok = await api('POST', '/bookings', { listing_id: listing.listing_id, preferred_datetime: when, service_address: 'House 1, Test Street, Bahawalpur', job_description: 'Test: 2 fans', budget: 2500 }, consumer);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.data.budget, 2500);
  await pool.query('DELETE FROM bookings WHERE booking_id = ?', [ok.body.data.booking_id]);
});

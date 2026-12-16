// backend/test/provider.test.js
// Automated tests for Module 5 (a provider managing their own business).
// Run with: npm test
// Registers a fresh test provider (t5.…@example.test) and deletes it,
// with its uploaded test photos, at the end.

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

const fs = require('fs');
const path = require('path');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sentInTests } = require('../src/utils/email');
const { UPLOAD_ROOT } = require('../src/middleware/upload');
const { call, loginAs } = require('./helpers');

const EMAIL = `t5.provider.${Date.now()}@example.test`;
const PASSWORD = 'Strong-pass-2026';
// A real 1x1 pixel PNG image
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let server, root, base, me, consumer, otherProvider;
const api = (method, p, body, cookie) => call(base, method, p, body, cookie);
const catId = async (name) => (await pool.query('SELECT category_id FROM categories WHERE name = ?', [name]))[0][0].category_id;

async function upload(cookie, buffer, filename, type, caption) {
  const form = new FormData();
  if (buffer) form.append('image', new Blob([buffer], { type }), filename);
  if (caption) form.append('caption', caption);
  const res = await fetch(`${base}/provider/portfolio`, { method: 'POST', headers: { Cookie: cookie }, body: form });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  server = app.listen(0);
  root = `http://localhost:${server.address().port}`;
  base = `${root}/api`;
  const reg = await api('POST', '/auth/register/provider', {
    full_name: 'Test Provider Five', email: EMAIL, password: PASSWORD, phone: '03001234567',
    city: 'Bahawalpur', cnic: '99999-9999995-5', experience_years: 2 });
  assert.equal(reg.status, 201);
  const token = [...sentInTests].reverse().find(e => e.to === EMAIL).text.match(/token=([0-9a-f]{64})/)[1];
  await api('POST', '/auth/verify-email', { token });
  me = await loginAs(base, EMAIL, PASSWORD);
  consumer = await loginAs(base, 'demo.consumer1@example.com', process.env.DEMO_PASSWORD);
  otherProvider = await loginAs(base, 'demo.electrician@example.com', process.env.DEMO_PASSWORD);
});

after(async () => {
  const [photos] = await pool.query(
    'SELECT file_path FROM provider_portfolio pp JOIN provider_profiles p ON p.provider_id = pp.provider_id JOIN users u ON u.user_id = p.user_id WHERE u.email = ?', [EMAIL]);
  for (const ph of photos) fs.rmSync(path.join(UPLOAD_ROOT, ph.file_path), { force: true });
  await pool.query('DELETE FROM users WHERE email = ?', [EMAIL]); // CASCADE removes the rest
  server.close();
  await pool.end();
});

// --- access --------------------------------------------------------------
test('T5.1 provider pages: 401 without login, 403 for a consumer', async () => {
  assert.equal((await api('GET', '/provider/profile')).status, 401);
  assert.equal((await api('GET', '/provider/profile', null, consumer)).status, 403);
});

test('T5.2 a new provider starts pending, with an empty profile', async () => {
  const r = await api('GET', '/provider/profile', null, me);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.status, 'pending');
  assert.deepEqual([r.body.data.categories, r.body.data.service_areas, r.body.data.listings, r.body.data.portfolio], [[], [], [], []]);
});

// --- profile ---------------------------------------------------------------
test('T5.3 profile details save; status and CNIC cannot be changed here', async () => {
  const r = await api('PATCH', '/provider/profile',
    { description: 'I fix wiring.', availability: 'Mon to Sat, 9 am to 6 pm', experience_years: 4, status: 'approved', cnic: '11111-1111111-1' }, me);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.description, 'I fix wiring.');
  assert.equal(r.body.data.experience_years, 4);
  assert.equal(r.body.data.status, 'pending');
  assert.equal(r.body.data.cnic, '99999-9999995-5');
  const bad = await api('PATCH', '/provider/profile', { experience_years: 80 }, me);
  assert.equal(bad.status, 400);
});

// --- categories --------------------------------------------------------------
test('T5.4 choose services with exactly one primary (D2)', async () => {
  const ids = [await catId('Electrician (Wiring & Fittings)'), await catId('Fan & Light Installation'), await catId('CCTV Installation')];
  const r = await api('PUT', '/provider/categories', { category_ids: ids, primary_id: ids[0] }, me);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.length, 3);
  assert.equal(r.body.data.filter(c => c.is_primary).length, 1);
  assert.equal(r.body.data[0].name, 'Electrician (Wiring & Fittings)');   // primary first
});

test('T5.5 wrong service choices are refused', async () => {
  const sub = await catId('Plumber');
  const main = await catId('Plumbing');
  assert.equal((await api('PUT', '/provider/categories', { category_ids: [sub], primary_id: 999 }, me)).status, 400);   // primary not chosen
  assert.equal((await api('PUT', '/provider/categories', { category_ids: [main], primary_id: main }, me)).status, 400); // a main category
  assert.equal((await api('PUT', '/provider/categories', { category_ids: [999999], primary_id: 999999 }, me)).status, 400);
  assert.equal((await api('PUT', '/provider/categories', { category_ids: [], primary_id: sub }, me)).status, 400);
});

// --- service areas ---------------------------------------------------------------
test('T5.6 service areas: cities from the list only; repeats are ignored', async () => {
  const r = await api('PUT', '/provider/service-areas', { cities: ['Multan', 'Bahawalpur', 'Multan'] }, me);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.data, ['Bahawalpur', 'Multan']);
  const bad = await api('PUT', '/provider/service-areas', { cities: ['Dubai'] }, me);
  assert.equal(bad.status, 400);
});

// --- listings -------------------------------------------------------------------
let listingId;
test('T5.7 create a listing in one of my services', async () => {
  const r = await api('POST', '/provider/listings', {
    category_id: await catId('Electrician (Wiring & Fittings)'), title: 'Full house wiring check',
    price_min: 2000, price_max: 6000, duration_estimate: '2 to 3 hours' }, me);
  assert.equal(r.status, 201);
  assert.equal(r.body.data.price_min, 2000);
  assert.equal(r.body.data.is_active, true);
  listingId = r.body.data.listing_id;
});

test('T5.8 listing rules: own services only, sensible prices', async () => {
  const notMine = await api('POST', '/provider/listings',
    { category_id: await catId('Plumber'), title: 'Pipe fitting job', price_min: 100, price_max: 200 }, me);
  assert.equal(notMine.status, 400);
  assert.ok(notMine.body.error.details.category_id);
  const backwards = await api('POST', '/provider/listings',
    { category_id: await catId('CCTV Installation'), title: 'Camera fitting', price_min: 5000, price_max: 1000 }, me);
  assert.equal(backwards.status, 400);
  assert.ok(backwards.body.error.details.price_max);
  const badPrice = await api('POST', '/provider/listings',
    { category_id: await catId('CCTV Installation'), title: 'Camera fitting', price_min: -5, price_max: 'lots' }, me);
  assert.equal(badPrice.status, 400);
});

test("T5.9 edit my listing; another provider cannot touch it", async () => {
  const r = await api('PATCH', `/provider/listings/${listingId}`, { price_max: 7000 }, me);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.price_max, 7000);
  const other = await api('PATCH', `/provider/listings/${listingId}`, { price_max: 1 }, otherProvider);
  assert.equal(other.status, 404);   // looks like it does not exist
});

test('T5.10 a service with active listings cannot be removed until they are switched off', async () => {
  const keep = [await catId('CCTV Installation')];
  const blocked = await api('PUT', '/provider/categories', { category_ids: keep, primary_id: keep[0] }, me);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'CATEGORY_IN_USE');
  const off = await api('PATCH', `/provider/listings/${listingId}`, { is_active: false }, me);
  assert.equal(off.body.data.is_active, false);
  const ok = await api('PUT', '/provider/categories', { category_ids: keep, primary_id: keep[0] }, me);
  assert.equal(ok.status, 200);
});

// --- portfolio ---------------------------------------------------------------------
let photo;
test('T5.11 upload a real image: saved under a new random name and served', async () => {
  const r = await upload(me, PNG, 'my photo.png', 'image/png', 'Finished wiring');
  assert.equal(r.status, 201);
  photo = r.body.data;
  assert.match(photo.file_path, /^portfolio\/[0-9a-f-]{36}\.png$/);
  const img = await fetch(root + photo.url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
});

test('T5.12 a fake image (text renamed .jpg) is refused', async () => {
  const r = await upload(me, Buffer.from('this is not a picture'), 'virus.jpg', 'image/jpeg');
  assert.equal(r.status, 400);
  assert.ok(r.body.error.details.image);
});

test('T5.13 an image over 2 MB, or no image at all, is refused', async () => {
  const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
  const tooBig = await upload(me, big, 'big.png', 'image/png');
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.body.error.code, 'FILE_TOO_LARGE');
  assert.equal((await upload(me, null)).status, 400);
});

test('T5.14 the 11th photo is refused (D3: up to 10)', async () => {
  for (let i = 2; i <= 10; i++) assert.equal((await upload(me, PNG, `p${i}.png`, 'image/png')).status, 201);
  const eleventh = await upload(me, PNG, 'p11.png', 'image/png');
  assert.equal(eleventh.status, 409);
  assert.equal(eleventh.body.error.code, 'LIMIT_REACHED');
  const files = fs.readdirSync(path.join(UPLOAD_ROOT, 'portfolio'));
  const [[count]] = await pool.query(
    'SELECT COUNT(*) AS n FROM provider_portfolio pp JOIN provider_profiles p ON p.provider_id = pp.provider_id JOIN users u ON u.user_id = p.user_id WHERE u.email = ?', [EMAIL]);
  assert.equal(count.n, 10);
  assert.ok(files.length >= 10);
});

test('T5.15 delete my photo (file removed too); not someone else\'s', async () => {
  assert.equal((await api('DELETE', `/provider/portfolio/${photo.image_id}`, null, otherProvider)).status, 404);
  assert.equal((await api('DELETE', `/provider/portfolio/${photo.image_id}`, null, me)).status, 200);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(fs.existsSync(path.join(UPLOAD_ROOT, photo.file_path)), false);
  assert.equal((await fetch(root + photo.url)).status, 404);
});

// --- review again after rejection ---------------------------------------------------
test('T5.16 only a rejected provider can ask for a new review', async () => {
  const notRejected = await api('POST', '/provider/profile/resubmit', null, me);
  assert.equal(notRejected.status, 409);
  await pool.query(
    "UPDATE provider_profiles pp JOIN users u ON u.user_id = pp.user_id SET pp.status = 'rejected', pp.rejection_reason = 'Add more detail' WHERE u.email = ?", [EMAIL]);
  const r = await api('POST', '/provider/profile/resubmit', null, me);
  assert.equal(r.status, 200);
  const profile = (await api('GET', '/provider/profile', null, me)).body.data;
  assert.equal(profile.status, 'pending');
  assert.equal(profile.rejection_reason, null);
});

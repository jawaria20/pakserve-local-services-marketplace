// backend/test/live-ready.test.js
// Automated tests for Module 15: notification emails, the information
// pages and the /services SEO pages. Run with: npm test

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '1000';
process.env.NOTIFY_EMAIL_DELAY_MS = '50';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sentInTests } = require('../src/utils/email');
const { notifyUser } = require('../src/utils/notify');
const { call, loginAs } = require('./helpers');

const EMAIL = `t15.consumer.${Date.now()}@example.test`;
const PASSWORD = 'Strong-pass-2026';
let server, site, base, me, provider, myUserId, bookingId;
const api = (method, p, body, cookie) => call(base, method, p, body, cookie);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const get = async (p) => { const r = await fetch(site + p, { redirect: 'manual' }); return { status: r.status, text: await r.text(), type: r.headers.get('content-type') }; };

before(async () => {
  server = app.listen(0);
  site = `http://localhost:${server.address().port}`;
  base = `${site}/api`;
  await api('POST', '/auth/register/consumer', { full_name: 'Test Consumer Fifteen', email: EMAIL, password: PASSWORD, phone: '03001515151', city: 'Bahawalpur' });
  const token = [...sentInTests].reverse().find(e => e.to === EMAIL).text.match(/token=([0-9a-f]{64})/)[1];
  await api('POST', '/auth/verify-email', { token });
  me = await loginAs(base, EMAIL, PASSWORD);
  [[{ user_id: myUserId }]] = await pool.query('SELECT user_id FROM users WHERE email = ?', [EMAIL]);
  provider = await loginAs(base, 'demo.electrician@example.com', process.env.DEMO_PASSWORD);
});

after(async () => {
  await sleep(200);
  if (bookingId) {
    await pool.query('DELETE FROM notifications WHERE related_booking_id = ?', [bookingId]);
    await pool.query('DELETE FROM bookings WHERE booking_id = ?', [bookingId]);
  }
  await pool.query('DELETE FROM notifications WHERE user_id = ?', [myUserId]);
  await pool.query('DELETE FROM users WHERE email = ?', [EMAIL]);
  server.close();
  await pool.end();
});

test('E1 a new booking emails the provider; accepting emails the customer (no phone numbers in emails)', async () => {
  const [[l]] = await pool.query(`SELECT sl.listing_id FROM service_listings sl JOIN provider_profiles pp ON pp.provider_id = sl.provider_id
    JOIN users u ON u.user_id = pp.user_id WHERE u.email = 'demo.electrician@example.com' AND sl.is_active = TRUE ORDER BY sl.listing_id LIMIT 1`);
  const d = new Date(Date.now() + 3 * 864e5); const pad = (n) => String(n).padStart(2, '0');
  const r = await api('POST', '/bookings', { listing_id: l.listing_id, preferred_datetime: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`, service_address: 'House 15, Street 5, Model Town, Bahawalpur' }, me);
  assert.equal(r.status, 201);
  bookingId = r.body.data.booking_id;
  await sleep(300);
  const toProvider = sentInTests.find(e => e.to === 'demo.electrician@example.com' && e.text.includes(`#${bookingId}`));
  assert.ok(toProvider, 'provider email');
  assert.equal(toProvider.subject, 'Update on your PakServe booking');
  assert.match(toProvider.text, /New booking request/);
  await api('POST', `/provider/bookings/${bookingId}/accept`, {}, provider);
  await sleep(300);
  const toMe = sentInTests.find(e => e.to === EMAIL && e.text.includes(`#${bookingId}`));
  assert.ok(toMe, 'customer email');
  assert.ok(!/03\d{9}/.test(toMe.text) && !/03\d{9}/.test(toProvider.text));
});

test('E2 no email when the change is rolled back', async () => {
  const before = sentInTests.length;
  const conn = await pool.getConnection();
  await conn.beginTransaction();
  await notifyUser(conn, { userId: myUserId, type: 'account_status', message: 'Rolled back test message' });
  await conn.rollback();
  conn.release();
  await sleep(300);
  assert.equal(sentInTests.slice(before).filter(e => e.text.includes('Rolled back test message')).length, 0);
});

test('E3 information pages exist, with site address filled in; footer links them', async () => {
  for (const p of ['/about.html', '/contact.html', '/privacy.html', '/terms.html']) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.ok(!r.text.includes('{{SITE_URL}}'), p);
    assert.match(r.text, /<h1>/);
  }
  const layout = await get('/js/layout.js');
  for (const p of ['/about.html', '/contact.html', '/privacy.html', '/terms.html', '/services']) assert.ok(layout.text.includes(`href="${p}"`), p);
});

test('E4 /services pages: real providers in the HTML, titles, breadcrumbs, structured data', async () => {
  const idx = await get('/services');
  assert.equal(idx.status, 200);
  assert.match(idx.text, /href="\/services\/electrical-services\/bahawalpur"/);
  const r = await get('/services/electrical-services/bahawalpur');
  assert.equal(r.status, 200);
  assert.match(r.text, /<title>Electrical Services in Bahawalpur \| Approved providers \| PakServe<\/title>/);
  assert.match(r.text, /Bilal Ahmed/);
  assert.match(r.text, /href="\/provider\.html\?id=\d+"/);
  assert.match(r.text, /"@type":"BreadcrumbList"/);
  assert.ok(!r.text.includes('noindex'));
  assert.ok(!/03\d{9}/.test(r.text) && !r.text.includes('@example.com'));      // no private details
});

test('E5 empty pages are noindex; unknown category or city is a 404; no HTML injection', async () => {
  const empty = await get('/services/event-and-photography-services/lodhran');
  assert.equal(empty.status, 200);
  assert.match(empty.text, /noindex/);
  assert.equal((await get('/services/not-a-service')).status, 404);
  assert.equal((await get('/services/electrical-services/london')).status, 404);
  assert.equal((await get('/services/%3Cscript%3E')).status, 404);
});

test('E6 sitemap lists the info pages and only /services pages that have providers', async () => {
  const r = await get('/sitemap.xml');
  assert.equal(r.status, 200);
  assert.match(r.text, /\/about\.html</);
  assert.match(r.text, /\/services\/electrical-services\/bahawalpur</);
  assert.ok(!r.text.includes('/services/event-and-photography-services/lodhran<'));
  const robots = await get('/robots.txt');
  assert.match(robots.text, /Disallow: \/account\.html/);
});

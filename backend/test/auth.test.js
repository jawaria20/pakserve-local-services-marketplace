// backend/test/auth.test.js
// Automated tests for Module 3 (authentication). Run with: npm test
// Uses the real database as pakserve_app. Test accounts use emails
// ending in @example.test and are deleted at the end.
// Needs the demo data (npm run seed:demo) and DEMO_PASSWORD in .env.

process.env.NODE_ENV = 'test';             // keep emails in memory
process.env.AUTH_RATE_LIMIT_MAX = '1000';  // do not hit rate limits

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sentInTests } = require('../src/utils/email');
const { requireAuth, requireRole } = require('../src/middleware/auth');
const errorHandler = require('../src/middleware/errorHandler');

const RUN = Date.now();
const mail = (name) => `t3.${name}.${RUN}@example.test`;
const GOOD_PASSWORD = 'Strong-pass-2026';
let server, base, roleServer, roleBase;

// --- helpers -------------------------------------------------------------
async function call(method, path, body, cookie, url = base) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(url + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json, setCookie: res.headers.get('set-cookie') };
}
const cookieFrom = (setCookie) => setCookie.split(';')[0];          // "pakserve_token=..."
const tokenFromLastEmail = (to) => {
  const email = [...sentInTests].reverse().find(e => e.to === to);
  assert.ok(email, `no email was sent to ${to}`);
  return email.text.match(/token=([0-9a-f]{64})/)[1];
};
const consumerData = (name) => ({ full_name: 'Test Consumer', email: mail(name), password: GOOD_PASSWORD, phone: '03001234567', city: 'Bahawalpur' });

before(async () => {
  server = app.listen(0); base = `http://localhost:${server.address().port}/api`;
  // A tiny app with role-protected routes, to test requireRole on its own
  const roles = express();
  roles.get('/admin-only', requireAuth, requireRole('admin'), (req, res) => res.json({ ok: true }));
  roles.get('/provider-only', requireAuth, requireRole('provider'), (req, res) => res.json({ ok: true }));
  roles.use(errorHandler);
  roleServer = roles.listen(0); roleBase = `http://localhost:${roleServer.address().port}`;
});

after(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE 't3.%@example.test'");
  server.close(); roleServer.close();
  await pool.end();
});

// --- registration ----------------------------------------------------------
test('T3.1 consumer registers and gets a verification email', async () => {
  const r = await call('POST', '/auth/register/consumer', consumerData('ali'));
  assert.equal(r.status, 201);
  assert.equal(r.body.data.user.role, 'consumer');
  assert.equal(r.body.data.user.password_hash, undefined);
  assert.match(tokenFromLastEmail(mail('ali')), /^[0-9a-f]{64}$/);
  const [[row]] = await pool.query('SELECT password_hash, is_verified FROM users WHERE email = ?', [mail('ali')]);
  assert.match(row.password_hash, /^\$2b\$12\$/);   // stored as bcrypt, cost 12
  assert.equal(row.is_verified, 0);
});

test('T3.2 same email again (different capitals) is refused', async () => {
  const r = await call('POST', '/auth/register/consumer', { ...consumerData('ali'), email: mail('ali').toUpperCase() });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'EMAIL_TAKEN');
});

test('T3.3 invalid fields are reported one by one', async () => {
  const r = await call('POST', '/auth/register/consumer',
    { full_name: 'A', email: 'not-an-email', password: 'short', phone: '12345', city: 'Paris' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'VALIDATION_ERROR');
  for (const field of ['full_name', 'email', 'password', 'phone', 'city']) {
    assert.ok(r.body.error.details[field], `expected a message for ${field}`);
  }
});

test('T3.4 password without a number is refused', async () => {
  const r = await call('POST', '/auth/register/consumer', { ...consumerData('weak'), password: 'OnlyLettersHere' });
  assert.equal(r.status, 400);
  assert.ok(r.body.error.details.password);
});

// --- email verification and login --------------------------------------------
test('T3.5 login before verifying the email is refused', async () => {
  const r = await call('POST', '/auth/login', { email: mail('ali'), password: GOOD_PASSWORD });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'EMAIL_NOT_VERIFIED');
});

test('T3.6 a wrong or malformed verification token is refused', async () => {
  assert.equal((await call('POST', '/auth/verify-email', { token: 'abc' })).status, 400);
  const r = await call('POST', '/auth/verify-email', { token: 'f'.repeat(64) });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'INVALID_LINK');
});

test('T3.7 the real token verifies once, and only once', async () => {
  const token = tokenFromLastEmail(mail('ali'));
  assert.equal((await call('POST', '/auth/verify-email', { token })).status, 200);
  const again = await call('POST', '/auth/verify-email', { token });
  assert.equal(again.status, 400);
  assert.equal(again.body.error.code, 'INVALID_LINK');
});

test('T3.8 wrong password and unknown email get the same answer', async () => {
  const wrong = await call('POST', '/auth/login', { email: mail('ali'), password: 'Wrong-pass-2026' });
  const unknown = await call('POST', '/auth/login', { email: mail('nobody'), password: GOOD_PASSWORD });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(wrong.body, unknown.body);
});

let aliCookie;
test('T3.9 login sets a secure httpOnly cookie and never returns the hash', async () => {
  const r = await call('POST', '/auth/login', { email: mail('ali'), password: GOOD_PASSWORD });
  assert.equal(r.status, 200);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /SameSite=Strict/i);
  assert.equal(JSON.stringify(r.body).includes('password'), false);
  aliCookie = cookieFrom(r.setCookie);
});

test('T3.10 /me needs a login and shows the right user', async () => {
  assert.equal((await call('GET', '/auth/me')).status, 401);
  const r = await call('GET', '/auth/me', null, aliCookie);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.email, mail('ali'));
  assert.equal(r.body.data.role, 'consumer');
  assert.equal(r.body.data.provider_status, undefined);
});

test('T3.11 a changed (forged) token is refused', async () => {
  const [name, value] = aliCookie.split('=');
  const parts = value.split('.');
  parts[1] = Buffer.from(JSON.stringify({ sub: 1, role: 'admin', pv: 'x' })).toString('base64url');
  const r = await call('GET', '/auth/me', null, `${name}=${parts.join('.')}`);
  assert.equal(r.status, 401);
});

// --- providers ---------------------------------------------------------------
const providerData = (name, cnic) => ({ ...consumerData(name), full_name: 'Test Provider', cnic, experience_years: 3, description: 'Test' });

test('T3.12 provider registers with a pending profile (transaction)', async () => {
  const r = await call('POST', '/auth/register/provider', providerData('sana', '99999-9999999-1'));
  assert.equal(r.status, 201);
  assert.equal(r.body.data.provider_status, 'pending');
  await call('POST', '/auth/verify-email', { token: tokenFromLastEmail(mail('sana')) });
  const login = await call('POST', '/auth/login', { email: mail('sana'), password: GOOD_PASSWORD });
  const me = await call('GET', '/auth/me', null, cookieFrom(login.setCookie));
  assert.equal(me.body.data.role, 'provider');
  assert.equal(me.body.data.provider_status, 'pending');
});

test('T3.13 duplicate CNIC: refused, and no half-made account is left behind', async () => {
  const r = await call('POST', '/auth/register/provider', providerData('copy', '99999-9999999-1'));
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'CNIC_TAKEN');
  const [[count]] = await pool.query('SELECT COUNT(*) AS n FROM users WHERE email = ?', [mail('copy')]);
  assert.equal(count.n, 0);  // the users row was rolled back
});

test('T3.14 provider fields are checked (CNIC, experience)', async () => {
  const r = await call('POST', '/auth/register/provider', { ...providerData('bad', '123'), experience_years: 99 });
  assert.equal(r.status, 400);
  assert.ok(r.body.error.details.cnic);
  assert.ok(r.body.error.details.experience_years);
});

// --- roles --------------------------------------------------------------------
test('T3.15 roles are enforced on the server', async () => {
  // consumer -> admin-only: forbidden
  assert.equal((await call('GET', '/admin-only', null, aliCookie, roleBase)).status, 403);
  // consumer -> provider-only: forbidden
  assert.equal((await call('GET', '/provider-only', null, aliCookie, roleBase)).status, 403);
  // demo provider -> provider-only: allowed
  const p = await call('POST', '/auth/login', { email: 'demo.electrician@example.com', password: process.env.DEMO_PASSWORD });
  assert.equal(p.status, 200, 'demo provider login (check DEMO_PASSWORD)');
  assert.equal((await call('GET', '/provider-only', null, cookieFrom(p.setCookie), roleBase)).status, 200);
  // not logged in -> 401
  assert.equal((await call('GET', '/admin-only', null, null, roleBase)).status, 401);
});

test('T3.16 an admin passes the admin check', async () => {
  const [result] = await pool.query(
    "INSERT INTO users (full_name, email, password_hash, phone, role, city, is_verified) VALUES ('Test Admin', ?, ?, '03001234567', 'admin', 'Bahawalpur', TRUE)",
    [mail('admin'), await require('bcryptjs').hash(GOOD_PASSWORD, 4)]);
  assert.ok(result.insertId);
  const login = await call('POST', '/auth/login', { email: mail('admin'), password: GOOD_PASSWORD });
  assert.equal((await call('GET', '/admin-only', null, cookieFrom(login.setCookie), roleBase)).status, 200);
});

// --- demo accounts -------------------------------------------------------------
test('T3.17 demo accounts: rejected provider sees the reason; suspended cannot log in', async () => {
  const rejected = await call('POST', '/auth/login', { email: 'demo.painter@example.com', password: process.env.DEMO_PASSWORD });
  const me = await call('GET', '/auth/me', null, cookieFrom(rejected.setCookie));
  assert.equal(me.body.data.provider_status, 'rejected');
  assert.ok(me.body.data.rejection_reason);
  const suspended = await call('POST', '/auth/login', { email: 'demo.carpenter@example.com', password: process.env.DEMO_PASSWORD });
  assert.equal(suspended.status, 403);
  assert.equal(suspended.body.error.code, 'ACCOUNT_DISABLED');
});

test('T3.18 suspending a user ends their current session at once', async () => {
  const login = await call('POST', '/auth/login', { email: mail('sana'), password: GOOD_PASSWORD });
  const cookie = cookieFrom(login.setCookie);
  await pool.query('UPDATE users SET is_active = FALSE WHERE email = ?', [mail('sana')]);
  const r = await call('GET', '/auth/me', null, cookie);
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'ACCOUNT_DISABLED');
});

// --- password reset --------------------------------------------------------------
test('T3.19 forgot password gives the same answer for unknown emails, and sends nothing', async () => {
  const before = sentInTests.length;
  const unknown = await call('POST', '/auth/forgot-password', { email: mail('nobody') });
  assert.equal(unknown.status, 200);
  assert.equal(sentInTests.length, before);
  const known = await call('POST', '/auth/forgot-password', { email: mail('ali') });
  assert.equal(known.body.message, unknown.body.message);
  assert.equal(sentInTests.length, before + 1);
});

test('T3.20 reset: new password works, old one and old sessions stop, link works once', async () => {
  const token = tokenFromLastEmail(mail('ali'));
  const NEW_PASSWORD = 'Brand-new-pass-77';
  assert.equal((await call('POST', '/auth/reset-password', { token, password: NEW_PASSWORD })).status, 200);
  assert.equal((await call('GET', '/auth/me', null, aliCookie)).status, 401);     // old session ended
  assert.equal((await call('POST', '/auth/login', { email: mail('ali'), password: GOOD_PASSWORD })).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: mail('ali'), password: NEW_PASSWORD })).status, 200);
  const reuse = await call('POST', '/auth/reset-password', { token, password: 'Another-pass-88' });
  assert.equal(reuse.status, 400);
  assert.equal(reuse.body.error.code, 'INVALID_LINK');
});

test('T3.21 logout clears the cookie', async () => {
  const r = await call('POST', '/auth/logout');
  assert.equal(r.status, 200);
  assert.match(r.setCookie, /pakserve_token=;/);
  assert.match(r.setCookie, /Expires=Thu, 01 Jan 1970/);
});

test('T3.22 session: guests get user null (200); logged-in users get themselves', async () => {
  const guest = await call('GET', '/auth/session');
  assert.equal(guest.status, 200);
  assert.equal(guest.body.data.user, null);
  const login = await call('POST', '/auth/login', { email: 'demo.consumer1@example.com', password: process.env.DEMO_PASSWORD });
  const r = await call('GET', '/auth/session', null, cookieFrom(login.setCookie));
  assert.equal(r.body.data.user.email, 'demo.consumer1@example.com');
  assert.equal(JSON.stringify(r.body).includes('password'), false);
});

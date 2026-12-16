// backend/test/helpers.js
// Shared tools for the automated tests.

const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const pool = require('../src/config/db');

// Sends a JSON request and returns { status, body, setCookie }
async function call(base, method, path, body, cookie) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json, setCookie: res.headers.get('set-cookie') };
}

const cookieFrom = (setCookie) => setCookie.split(';')[0];

// Logs in and returns the cookie to send with later requests
async function loginAs(base, email, password) {
  const r = await call(base, 'POST', '/auth/login', { email, password });
  assert.equal(r.status, 200, `login as ${email} failed: ${JSON.stringify(r.body)}`);
  return cookieFrom(r.setCookie);
}

// A permanent admin used only by the tests. It is kept (not deleted),
// because the audit lines it writes can never be deleted by the app (D8)
// and each audit line must point to an existing admin.
const TEST_ADMIN = { email: 'tests.admin@example.test', password: 'Tests-admin-2026' };
async function ensureTestAdmin() {
  const [rows] = await pool.query('SELECT user_id FROM users WHERE email = ?', [TEST_ADMIN.email]);
  if (rows.length) return rows[0].user_id;
  const hash = await bcrypt.hash(TEST_ADMIN.password, 12);
  const [r] = await pool.query(
    `INSERT INTO users (full_name, email, password_hash, phone, role, city, is_verified)
     VALUES ('Automated Tests Admin', ?, ?, '03000000099', 'admin', 'Bahawalpur', TRUE)`,
    [TEST_ADMIN.email, hash]);
  return r.insertId;
}

module.exports = { call, cookieFrom, loginAs, TEST_ADMIN, ensureTestAdmin };

// backend/test/categories.test.js
// Automated tests for Module 4 (categories). Run with: npm test
// Test categories are named "Zz Test ..." and are deleted at the end.
// Their audit lines stay: the app can never delete audit history (D8).

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/db');
const { call, loginAs, TEST_ADMIN, ensureTestAdmin } = require('./helpers');

let server, base, admin, adminId, consumer;
const api = (method, path, body, cookie) => call(base, method, path, body, cookie);

before(async () => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
  adminId = await ensureTestAdmin();
  admin = await loginAs(base, TEST_ADMIN.email, TEST_ADMIN.password);
  consumer = await loginAs(base, 'demo.consumer1@example.com', process.env.DEMO_PASSWORD);
});

after(async () => {
  // Subcategories first (a parent with children cannot be deleted: RESTRICT)
  await pool.query("DELETE FROM categories WHERE name LIKE 'Zz Test%' AND parent_id IS NOT NULL");
  await pool.query("DELETE FROM categories WHERE name LIKE 'Zz Test%'");
  server.close();
  await pool.end();
});

const plumbingId = async () => {
  const [[row]] = await pool.query("SELECT category_id FROM categories WHERE name = 'Plumbing' AND parent_id IS NULL");
  return row.category_id;
};

// --- public ----------------------------------------------------------------
test('T4.1 public list: 10 parents with 61 subcategories, A to Z', async () => {
  const r = await api('GET', '/categories');
  assert.equal(r.status, 200);
  const parents = r.body.data;
  assert.equal(parents.length, 10);
  assert.equal(parents.reduce((n, p) => n + p.subcategories.length, 0), 61);
  const names = parents.map(p => p.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  assert.equal(parents.find(p => p.name === 'Plumbing').subcategories.length, 6);
});

test('T4.2 one category: a parent with its subcategories', async () => {
  const r = await api('GET', `/categories/${await plumbingId()}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.name, 'Plumbing');
  assert.equal(r.body.data.subcategories.length, 6);
});

test('T4.3 one category: a subcategory shows its parent', async () => {
  const [[sub]] = await pool.query("SELECT category_id FROM categories WHERE name = 'Plumber'");
  const r = await api('GET', `/categories/${sub.category_id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.parent_name, 'Plumbing');
});

test('T4.4 unknown id gives 404; a word instead of a number gives 400', async () => {
  assert.equal((await api('GET', '/categories/999999')).status, 404);
  assert.equal((await api('GET', '/categories/abc')).status, 400);
});

// --- admin protection ---------------------------------------------------------
test('T4.5 admin category routes: 401 without login, 403 for a consumer', async () => {
  assert.equal((await api('GET', '/admin/categories')).status, 401);
  assert.equal((await api('GET', '/admin/categories', null, consumer)).status, 403);
  assert.equal((await api('POST', '/admin/categories', { name: 'Zz Test Hack' }, consumer)).status, 403);
});

// --- admin create -----------------------------------------------------------------
let newSubId;
test('T4.6 admin adds a subcategory; an audit line is written', async () => {
  const r = await api('POST', '/admin/categories', { name: 'Zz Test Pipe Welding', parent_id: await plumbingId(), icon: 'wrench' }, admin);
  assert.equal(r.status, 201);
  newSubId = r.body.data.category_id;
  const [[log]] = await pool.query(
    "SELECT admin_id, action FROM admin_audit_log WHERE target_type = 'category' AND target_id = ? ORDER BY log_id DESC LIMIT 1", [newSubId]);
  assert.equal(log.action, 'create_category');
  assert.equal(log.admin_id, adminId);
});

test('T4.7 same subcategory name under the same parent is refused', async () => {
  const r = await api('POST', '/admin/categories', { name: 'Zz Test Pipe Welding', parent_id: await plumbingId() }, admin);
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'CATEGORY_EXISTS');
});

test('T4.8 a third level is refused; an unknown parent is refused', async () => {
  const third = await api('POST', '/admin/categories', { name: 'Zz Test Third Level', parent_id: newSubId }, admin);
  assert.equal(third.status, 400);
  assert.ok(third.body.error.details.parent_id);
  const unknown = await api('POST', '/admin/categories', { name: 'Zz Test Orphan', parent_id: 999999 }, admin);
  assert.equal(unknown.status, 400);
});

let newParentId;
test('T4.9 admin adds a main category; a duplicate main name is refused', async () => {
  const r = await api('POST', '/admin/categories', { name: 'Zz Test Main' }, admin);
  assert.equal(r.status, 201);
  newParentId = r.body.data.category_id;
  const dup = await api('POST', '/admin/categories', { name: 'Zz Test Main' }, admin);
  assert.equal(dup.status, 409);
});

test('T4.10 bad input is explained (short name, bad icon, nothing to change)', async () => {
  const r = await api('POST', '/admin/categories', { name: 'x', icon: 'Bad Icon!' }, admin);
  assert.equal(r.status, 400);
  assert.ok(r.body.error.details.name);
  assert.ok(r.body.error.details.icon);
  const empty = await api('PATCH', `/admin/categories/${newSubId}`, {}, admin);
  assert.equal(empty.status, 400);
});

// --- admin update ------------------------------------------------------------------
test('T4.11 rename is saved and audited with the old name', async () => {
  const r = await api('PATCH', `/admin/categories/${newSubId}`, { name: 'Zz Test Pipe Repair' }, admin);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.name, 'Zz Test Pipe Repair');
  const [[log]] = await pool.query(
    "SELECT action, reason FROM admin_audit_log WHERE target_type = 'category' AND target_id = ? ORDER BY log_id DESC LIMIT 1", [newSubId]);
  assert.equal(log.action, 'update_category');
  assert.match(log.reason, /Zz Test Pipe Welding/);
});

test('T4.12 switching a subcategory off hides it from the public, not from the admin', async () => {
  const off = await api('PATCH', `/admin/categories/${newSubId}`, { is_active: false, reason: 'Testing' }, admin);
  assert.equal(off.status, 200);
  const plumbing = (await api('GET', '/categories')).body.data.find(p => p.name === 'Plumbing');
  assert.equal(plumbing.subcategories.some(s => s.category_id === newSubId), false);
  assert.equal((await api('GET', `/categories/${newSubId}`)).status, 404);
  const adminView = (await api('GET', '/admin/categories', null, admin)).body.data.find(p => p.name === 'Plumbing');
  assert.equal(adminView.subcategories.find(s => s.category_id === newSubId).is_active, 0);
  const [[log]] = await pool.query(
    "SELECT action FROM admin_audit_log WHERE target_type = 'category' AND target_id = ? ORDER BY log_id DESC LIMIT 1", [newSubId]);
  assert.equal(log.action, 'deactivate_category');
});

test('T4.13 switching a main category off hides its whole group', async () => {
  await api('POST', '/admin/categories', { name: 'Zz Test Child', parent_id: newParentId }, admin);
  await api('PATCH', `/admin/categories/${newParentId}`, { is_active: false }, admin);
  const list = (await api('GET', '/categories')).body.data;
  assert.equal(list.some(p => p.category_id === newParentId), false);
  const [[child]] = await pool.query("SELECT category_id FROM categories WHERE name = 'Zz Test Child'");
  assert.equal((await api('GET', `/categories/${child.category_id}`)).status, 404);
});

test('T4.14 switching it back on shows it again', async () => {
  const r = await api('PATCH', `/admin/categories/${newSubId}`, { is_active: true }, admin);
  assert.equal(r.status, 200);
  assert.equal((await api('GET', `/categories/${newSubId}`)).status, 200);
});

test('T4.15 admin list shows how many providers and listings use each category', async () => {
  const plumbing = (await api('GET', '/admin/categories', null, admin)).body.data.find(p => p.name === 'Plumbing');
  const plumber = plumbing.subcategories.find(s => s.name === 'Plumber');
  assert.equal(plumber.providers, 1);  // demo plumber
  assert.equal(plumber.listings, 1);
});

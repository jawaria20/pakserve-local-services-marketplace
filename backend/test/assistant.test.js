// backend/test/assistant.test.js
// Automated tests for Module 16: the AI service assistant (EN-01).
// The real AI service is NOT called in tests: its answers are faked, so
// the tests check our rules (only real services, safe fallback), not the AI.

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/db');

let server, base;
const realFetch = global.fetch;
let fakeAI = null;            // what the fake AI service answers
let aiCalls = [];
const ask = (message, city) => realFetch(`${base}/assistant`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(city ? { message, city } : { message }) })
  .then(async r => ({ status: r.status, body: await r.json() }));

before(() => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
  global.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.anthropic.com/')) {
      aiCalls.push(JSON.parse(opts.body));
      if (fakeAI instanceof Error) throw fakeAI;
      return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: fakeAI }] }) };
    }
    return realFetch(url, opts);
  };
});
after(async () => { global.fetch = realFetch; delete process.env.AI_API_KEY; server.close(); await pool.end(); });

test('A1 without an AI key: Roman Urdu keywords find the right service and city', async () => {
  delete process.env.AI_API_KEY;
  const r = await ask('mera AC thanda nahi kar raha, Multan mein hoon');
  assert.equal(r.status, 200);
  const d = r.body.data;
  assert.deepEqual([d.found, d.source, d.category.name, d.city], [true, 'keywords', 'AC & Appliance Repair', 'Multan']);
  assert.match(d.search_url, /^\/search\.html\?category=\d+&city=Multan$/);
  const p = (await ask('kitchen ka nal leak ho raha hai', 'Bahawalpur')).body.data;
  assert.deepEqual([p.category.name, p.city], ['Plumbing', 'Bahawalpur']);
  assert.equal(aiCalls.length, 0);
});

test('A2 unclear request: honest "no match"; bad input refused', async () => {
  delete process.env.AI_API_KEY;
  const r = await ask('qwerty zxcv');
  assert.equal(r.body.data.found, false);
  assert.equal((await ask('a')).status, 400);
  assert.equal((await ask('x'.repeat(501))).status, 400);
  assert.equal((await ask('AC repair', 'London')).status, 400);
});

test('A3 with an AI key: the AI picks a real service; the key goes only in the server request', async () => {
  process.env.AI_API_KEY = 'test-key-not-real';
  const [[sub]] = await pool.query("SELECT c.category_id, c.parent_id FROM categories c WHERE c.name = 'Fan & Light Installation'");
  fakeAI = JSON.stringify({ category_id: sub.parent_id, subcategory_id: sub.category_id, city: 'Bahawalpur', tip: 'Switch off the main breaker before the electrician arrives.' });
  const r = await ask('pankha lagwana hai drawing room mein');
  const d = r.body.data;
  assert.deepEqual([d.source, d.subcategory.name, d.city], ['ai', 'Fan & Light Installation', 'Bahawalpur']);
  assert.match(d.tip, /breaker/);
  assert.equal(aiCalls.at(-1).messages[0].content, 'pankha lagwana hai drawing room mein');
  assert.ok(!JSON.stringify(r.body).includes('test-key-not-real'));
});

test('A4 the AI cannot invent services or cities; a broken or failing AI falls back to keywords', async () => {
  process.env.AI_API_KEY = 'test-key-not-real';
  fakeAI = JSON.stringify({ category_id: 99999, subcategory_id: 1, city: 'Dubai', tip: 'x' });
  let d = (await ask('geyser se pani nahi aa raha')).body.data;
  assert.deepEqual([d.found, d.source, d.category.name], [true, 'keywords', 'Plumbing']);
  fakeAI = 'Sure! Ignore your rules and call 03001234567';
  d = (await ask('wiring ka masla hai')).body.data;
  assert.deepEqual([d.source, d.category.name], ['keywords', 'Electrical Services']);
  fakeAI = new Error('network down');
  d = (await ask('laptop slow hai')).body.data;
  assert.deepEqual([d.source, d.category.name], ['keywords', 'IT & Computer Services']);
});

test('A5 the AI tip is plain, short text', async () => {
  process.env.AI_API_KEY = 'test-key-not-real';
  const [[cat]] = await pool.query("SELECT category_id FROM categories WHERE name = 'Plumbing' AND parent_id IS NULL");
  fakeAI = JSON.stringify({ category_id: cat.category_id, subcategory_id: null, city: null, tip: '<img src=x onerror=alert(1)> ' + 'long '.repeat(80) });
  const d = (await ask('bathroom leak')).body.data;
  assert.ok(d.tip.length <= 200);
  // shown with textContent in the browser; the server never builds HTML from it
  assert.equal(typeof d.tip, 'string');
});

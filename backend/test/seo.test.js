// backend/test/seo.test.js
// Automated tests for the SEO basics: page tags, robots.txt and sitemap.xml. Run with: npm test

process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const app = require('../src/app');
const pool = require('../src/config/db');
const { APP_URL } = require('../src/config/auth');

const SITE = APP_URL.replace(/\/+$/, '');
const FRONTEND = path.join(__dirname, '..', '..', 'frontend');
let server, base;

before(() => { server = app.listen(0); base = `http://localhost:${server.address().port}`; });
after(async () => { server.close(); await pool.end(); });

const get = async (p) => { const r = await fetch(base + p); return { status: r.status, type: r.headers.get('content-type') || '', csp: r.headers.get('content-security-policy'), text: await r.text() }; };
const pick = (html, re) => (html.match(re) || [])[1];

test('S1 home page: site address filled in, no {{SITE_URL}} left', async () => {
  for (const p of ['/', '/index.html']) {
    const r = await get(p);
    assert.equal(r.status, 200);
    assert.match(r.type, /text\/html/);
    assert.ok(!r.text.includes('{{SITE_URL}}'), `${p} still has {{SITE_URL}}`);
    assert.equal(pick(r.text, /<link rel="canonical" href="([^"]+)"/), `${SITE}/`);
    assert.equal(pick(r.text, /<meta property="og:image" content="([^"]+)"/), `${SITE}/assets/img/og-image.jpg`);
    assert.ok(r.csp, 'security headers still sent');
  }
});

test('S2 home page: title, description, one H1, focus keyword', async () => {
  const { text } = await get('/');
  const title = pick(text, /<title>([^<]+)<\/title>/);
  const desc = pick(text, /<meta name="description" content="([^"]+)"/);
  assert.ok(title.length <= 60, `title is ${title.length} characters`);
  assert.ok(desc.length >= 70 && desc.length <= 160, `description is ${desc.length} characters`);
  assert.equal((text.match(/<h1[\s>]/g) || []).length, 1, 'exactly one H1');
  assert.match(title, /local services marketplace in pakistan/i);
  assert.match(text, /<p class="lead">[^]*local services marketplace in Pakistan/i, 'focus keyword in the first paragraph');
});

test('S3 structured data is valid JSON with the right types', async () => {
  const { text } = await get('/');
  const raw = pick(text, /<script type="application\/ld\+json">([^]*?)<\/script>/);
  const data = JSON.parse(raw);
  assert.deepEqual(data.map(d => d['@type']).sort(), ['Organization', 'WebSite']);
  const site = data.find(d => d['@type'] === 'WebSite');
  assert.equal(site.potentialAction.target.urlTemplate, `${SITE}/search.html?q={search_term_string}`);
});

test('S4 share image exists and is 1200 x 630', async () => {
  const r = await fetch(`${base}/assets/img/og-image.jpg`);
  assert.equal(r.status, 200);
  const buf = Buffer.from(await r.arrayBuffer());
  // read the JPEG size from its SOF marker
  let i = 2, w, h;
  while (i < buf.length) {
    const marker = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if (marker >= 0xC0 && marker <= 0xC2) { h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); break; }
    i += 2 + len;
  }
  assert.deepEqual([w, h], [1200, 630]);
});

test('S5 robots.txt blocks the API and private pages, points to the sitemap', async () => {
  const r = await get('/robots.txt');
  assert.equal(r.status, 200);
  assert.match(r.type, /text\/plain/);
  for (const line of ['User-agent: *', 'Disallow: /api/', 'Disallow: /dashboard.html', `Sitemap: ${SITE}/sitemap.xml`]) assert.ok(r.text.includes(line), `missing: ${line}`);
});

test('S6 sitemap.xml lists only pages that really exist', async () => {
  const r = await get('/sitemap.xml');
  assert.equal(r.status, 200);
  assert.match(r.type, /application\/xml/);
  assert.match(r.text, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  const locs = [...r.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&'));
  assert.ok(locs.includes(`${SITE}/`), 'home page listed');
  for (const loc of locs) {
    if (new URL(loc).pathname.startsWith('/services')) {          // built by the server (Module 15)
      assert.equal((await get(new URL(loc).pathname)).status, 200, `sitemap lists ${loc} but it does not open`);
      continue;
    }
    const file = new URL(loc).pathname === '/' ? 'index.html' : new URL(loc).pathname.slice(1);
    assert.ok(fs.existsSync(path.join(FRONTEND, file)), `sitemap lists ${loc} but ${file} does not exist`);
  }
  assert.ok(!r.text.includes('dashboard'), 'private pages are not listed');
});

test('S7 the page handler cannot be used to read other files', async () => {
  for (const p of ['/..%2Fbackend%2F.env', '/%2e%2e/backend/.env', '/../backend/package.json', '/nope.html']) {
    const r = await get(p);
    assert.ok(r.status === 404 || r.status === 400, `${p} gave ${r.status}`);
    assert.ok(!/JWT_SECRET|DB_PASSWORD|"dependencies"/.test(r.text), `${p} leaked a private file`);
  }
});

test('S8 capital letters redirect to the one lowercase address (same on Windows and Linux)', async () => {
  for (const [from, to] of [['/INDEX.HTML', '/index.html'], ['/Search.html?city=Multan', '/search.html?city=Multan'], ['/NOPE.HTML', '/nope.html']]) {
    const r = await fetch(base + from, { redirect: 'manual' });
    assert.equal(r.status, 301, from);
    assert.equal(r.headers.get('location'), to);
  }
  const home = await get('/index.html');
  assert.equal(home.status, 200);
  assert.ok(!home.text.includes('{{SITE_URL}}'));
  assert.equal((await get('/nope.html')).status, 404, 'a missing page is still 404 after the redirect');
});

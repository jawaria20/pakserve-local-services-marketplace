// backend/src/routes/seo.routes.js
// Search-engine helpers (SEO basics):
//   - website pages: fill in {{SITE_URL}} (canonical link, share tags, structured data)
//   - /robots.txt: tells search engines what they may visit
//   - /sitemap.xml: lists the public pages, including one search page per category
// The site address comes from APP_URL in .env, so moving to a real domain is one line.

const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const { APP_URL } = require('../config/auth');
const categoryService = require('../services/category.service');

const router = express.Router();
const FRONTEND = path.join(__dirname, '..', '..', '..', 'frontend');
const SITE_URL = APP_URL.replace(/\/+$/, '');

// Pages search engines may list. Account and dashboard pages are left out on purpose.
const PUBLIC_PAGES = [
  { file: 'index.html', loc: '/', priority: '1.0', changefreq: 'daily' },
  { file: 'search.html', loc: '/search.html', priority: '0.9', changefreq: 'daily' },
  { file: 'register.html', loc: '/register.html?role=provider', priority: '0.6', changefreq: 'monthly' },
  { file: 'about.html', loc: '/about.html', priority: '0.5', changefreq: 'monthly' },
  { file: 'contact.html', loc: '/contact.html', priority: '0.5', changefreq: 'monthly' },
  { file: 'privacy.html', loc: '/privacy.html', priority: '0.3', changefreq: 'yearly' },
  { file: 'terms.html', loc: '/terms.html', priority: '0.3', changefreq: 'yearly' }
];

const exists = (file) => fs.access(path.join(FRONTEND, file)).then(() => true, () => false);
const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 0. One address per page: /INDEX.HTML or /Search.html redirect to the lowercase address.
//    (Windows ignores capital letters in file names and Linux does not; this makes both behave the same,
//    and search engines see a single address for each page.)
router.get(/\.html$/i, (req, res, next) => {
  if (req.path === req.path.toLowerCase()) return next();
  const query = req.originalUrl.slice(req.originalUrl.indexOf('?') >= 0 ? req.originalUrl.indexOf('?') : req.originalUrl.length);
  res.redirect(301, req.path.toLowerCase() + query);
});

// 1. Website pages: "/" or "/some-page.html" (letters, digits and dashes only, so no "../" tricks)
router.get(/^\/(?:[a-z0-9-]+\.html)?$/, async (req, res, next) => {
  const file = req.path === '/' ? 'index.html' : req.path.slice(1);
  try {
    const html = await fs.readFile(path.join(FRONTEND, file), 'utf8');
    res.type('html').set('Cache-Control', 'no-cache').send(html.replaceAll('{{SITE_URL}}', SITE_URL));
  } catch (err) {
    if (err.code === 'ENOENT') return next();   // not a page we have: normal 404 handling
    next(err);
  }
});

// 2. robots.txt
router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send([
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /dashboard.html',
    'Disallow: /verify-email.html',
    'Disallow: /reset-password.html',
    'Disallow: /account.html',
    '',
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    ''
  ].join('\n'));
});

// 3. sitemap.xml: only pages that really exist, plus one search page per active main category
router.get('/sitemap.xml', async (req, res, next) => {
  try {
    const urls = [];
    for (const p of PUBLIC_PAGES) {
      if (await exists(p.file)) urls.push({ loc: SITE_URL + p.loc, priority: p.priority, changefreq: p.changefreq });
    }
    if (await exists('search.html')) {
      const parents = await categoryService.listPublic();
      for (const c of parents) urls.push({ loc: `${SITE_URL}/search.html?category=${c.category_id}`, priority: '0.8', changefreq: 'weekly' });
    }
    // SEO landing pages with real providers (EN-02)
    for (const e of await require('./landing.routes').sitemapEntries()) {
      urls.push({ loc: SITE_URL + e.loc, priority: e.priority, changefreq: 'weekly' });
    }
    const body = urls.map(u =>
      `  <url><loc>${xmlEscape(u.loc)}</loc><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`).join('\n');
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
  } catch (err) { next(err); }
});

module.exports = router;

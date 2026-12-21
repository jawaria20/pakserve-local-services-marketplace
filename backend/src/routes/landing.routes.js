// backend/src/routes/landing.routes.js
// SEO landing pages (EN-02), built on the server so search engines can
// read them without running JavaScript:
//   /services                         all services, with city links
//   /services/electrical-services     one main category, all cities
//   /services/electrical-services/bahawalpur   one category in one city
// Each page lists real approved providers from the database. A page with
// no providers yet is still shown to people but marked "noindex", so
// search engines do not list empty pages.

const express = require('express');
const { APP_URL } = require('../config/auth');
const { CITIES } = require('../config/cities');
const categoryService = require('../services/category.service');
const searchService = require('../services/search.service');

const router = express.Router();
const SITE_URL = APP_URL.replace(/\/+$/, '');

const slug = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = (n) => `Rs ${Number(n).toLocaleString('en-PK')}`;
const cityBySlug = new Map(CITIES.map(c => [slug(c), c]));

async function categories() {
  const list = await categoryService.listPublic();
  return list.map(c => ({ ...c, slug: slug(c.name) }));
}

function page({ title, description, canonical, noindex, crumbs, body, jsonld }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${h(title)}</title>
  <meta name="description" content="${h(description)}">
  <link rel="canonical" href="${h(SITE_URL + canonical)}">
  ${noindex ? '<meta name="robots" content="noindex, follow">' : ''}
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="PakServe">
  <meta property="og:title" content="${h(title)}">
  <meta property="og:description" content="${h(description)}">
  <meta property="og:url" content="${h(SITE_URL + canonical)}">
  <meta property="og:image" content="${h(SITE_URL)}/assets/img/og-image.jpg">
  <meta name="theme-color" content="#0B5D3B">
  <link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/assets/img/brand/favicon-32.png" type="image/png" sizes="32x32">
  <link rel="preload" href="/assets/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/assets/fonts/dm-sans.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/base.css">
  <link rel="stylesheet" href="/css/layout.css">
  <link rel="stylesheet" href="/css/components.css">
  <link rel="stylesheet" href="/css/pages.css">
  <script type="module" src="/js/pages.js"></script>
  <script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>
</head>
<body class="page-info">
  <div id="site-header"></div>
  <main id="main">
    <section class="pg-hero">
      <div class="container">
        <nav class="pg-crumbs" aria-label="Breadcrumb"><ol>${crumbs.map(([label, href], i) =>
          `<li>${href && i < crumbs.length - 1 ? `<a href="${h(href)}">${h(label)}</a>` : `<span aria-current="page">${h(label)}</span>`}</li>`).join('')}</ol></nav>
        ${body.hero}
      </div>
    </section>
    <section class="pg-body"><div class="container">${body.main}</div></section>
  </main>
  <div id="site-footer"></div>
</body>
</html>`;
}

const crumbLd = (crumbs) => ({
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE_URL + (href || '') }))
});

function providerCards(list) {
  return `<ul class="pg-pros">${list.map(p => {
    const name = p.full_name.replace(/\s*\(demo\)\s*/i, '').trim();
    const rating = p.review_count > 0 ? `★ ${Number(p.avg_rating).toFixed(1)} (${p.review_count} review${p.review_count === 1 ? '' : 's'})` : 'New on PakServe';
    return `<li><a class="pg-pro" href="/provider.html?id=${p.provider_id}">
      <span class="pg-pro-av" aria-hidden="true">${h(name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase())}</span>
      <span class="pg-pro-main"><b>${h(name)}</b><small>${h(p.primary_service || '')} · ${p.experience_years} years · ${h(p.city)}</small>
        <small class="pg-pro-rate">${h(rating)}</small></span>
      <span class="pg-pro-price">${p.price_from ? `from <b>${h(rs(p.price_from))}</b>` : ''}</span>
    </a></li>`;
  }).join('')}</ul>`;
}

// /services
router.get('/services', async (req, res, next) => {
  try {
    const cats = await categories();
    const crumbs = [['Home', '/'], ['Services', '/services']];
    const body = {
      hero: `<p class="pg-kicker">All services · <span lang="ur" dir="rtl">تمام خدمات</span></p>
        <h1>Local services across Pakistan</h1>
        <p class="pg-lead">Choose a service and your city to see approved providers, their prices and reviews.</p>`,
      main: `<div class="pg-cats">${cats.map(c => `<section class="pg-cat">
          <h2><a href="/services/${c.slug}">${h(c.name)}</a></h2>
          <p>${c.subcategories.slice(0, 5).map(s => h(s.name)).join(' · ')}</p>
          <p class="pg-cities">${CITIES.map(city => `<a href="/services/${c.slug}/${slug(city)}">${h(city)}</a>`).join('')}</p>
        </section>`).join('')}</div>`
    };
    res.type('html').set('Cache-Control', 'public, max-age=300').send(page({
      title: 'All local services in Pakistan | PakServe',
      description: 'Electricians, plumbers, AC repair, cleaning, beauty, tutors, IT and more in Bahawalpur, Multan, Lahore, Karachi and other cities. Approved providers, clear prices, real reviews.',
      canonical: '/services', crumbs, body,
      jsonld: { '@context': 'https://schema.org', '@graph': [crumbLd(crumbs)] }
    }));
  } catch (err) { next(err); }
});

// /services/:category  and  /services/:category/:city
router.get(['/services/:cat', '/services/:cat/:city'], async (req, res, next) => {
  try {
    const cats = await categories();
    const cat = cats.find(c => c.slug === req.params.cat);
    const city = req.params.city ? cityBySlug.get(req.params.city) : null;
    if (!cat || (req.params.city && !city)) return next();          // normal 404

    const data = await searchService.search({ category: cat.category_id, city: city || null, sort: 'rating', page: 1, limit: 24 });
    const where = city ? ` in ${city}` : ' in Pakistan';
    const canonical = `/services/${cat.slug}${city ? `/${slug(city)}` : ''}`;
    const crumbs = [['Home', '/'], ['Services', '/services'], [cat.name, `/services/${cat.slug}`]];
    if (city) crumbs.push([city, canonical]);
    const searchLink = `/search.html?category=${cat.category_id}${city ? `&city=${encodeURIComponent(city)}` : ''}`;
    const prices = data.results.map(p => p.price_from).filter(Boolean);
    const cheapest = prices.length ? Math.min(...prices) : null;

    const otherCities = CITIES.filter(c => c !== city).map(c => `<a href="/services/${cat.slug}/${slug(c)}">${h(c)}</a>`).join('');
    const body = {
      hero: `<p class="pg-kicker">${h(cat.name)}${city ? ` · ${h(city)}` : ''}</p>
        <h1>${h(cat.name)}${h(where)}</h1>
        <p class="pg-lead">${data.total ? `${data.total} approved provider${data.total === 1 ? '' : 's'}${h(where)}` : `No approved providers${h(where)} yet`}${cheapest ? `, prices from ${h(rs(cheapest))}` : ''}. Compare, book online, and pay after the job: online with JazzCash or Easypaisa, or in cash.</p>
        <p class="pg-hero-btns"><a class="btn btn-gold btn-lg" href="${h(searchLink)}">See all and filter</a>
          <a class="btn btn-outline-light" href="/register.html?role=provider">Offer this service</a></p>`,
      main: `${data.total ? providerCards(data.results) : `<div class="pg-empty"><h2>Be the first ${h(cat.name.toLowerCase())} provider${h(where)}</h2>
          <p>Customers are looking. Join free, and our team will review your profile.</p>
          <a class="btn btn-primary" href="/register.html?role=provider">Join as a provider</a></div>`}
        <section class="pg-block"><h2>Services in ${h(cat.name)}</h2>
          <ul class="pg-subs">${cat.subcategories.map(s => `<li><a href="/search.html?category=${s.category_id}${city ? `&city=${encodeURIComponent(city)}` : ''}">${h(s.name)}</a></li>`).join('')}</ul></section>
        <section class="pg-block"><h2>How booking works</h2>
          <ol class="pg-steps"><li><b>Choose</b> an approved provider and compare prices and reviews.</li>
            <li><b>Book</b> a day and time. The provider accepts, and you can call or WhatsApp them.</li>
            <li><b>Pay after the job</b>, online or in cash, and leave an honest review.</li></ol></section>
        <section class="pg-block"><h2>${h(cat.name)} in other cities</h2><p class="pg-cities">${otherCities}</p></section>`
    };
    const jsonld = { '@context': 'https://schema.org', '@graph': [crumbLd(crumbs), {
      '@type': 'ItemList', name: `${cat.name}${where}`,
      itemListElement: data.results.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_URL}/provider.html?id=${p.provider_id}`, name: p.full_name.replace(/\s*\(demo\)\s*/i, '') }))
    }] };
    res.type('html').set('Cache-Control', 'public, max-age=300').send(page({
      title: `${cat.name}${where} | Approved providers | PakServe`,
      description: `Book approved ${cat.name.toLowerCase()} providers${where}. ${cat.subcategories.slice(0, 4).map(s => s.name).join(', ')}. Clear prices, real reviews, pay after the job.`.slice(0, 300),
      canonical, noindex: data.total === 0, crumbs, body, jsonld
    }));
  } catch (err) { next(err); }
});

// For the sitemap: pages that have at least one provider
async function sitemapEntries() {
  const cats = await categories();
  const out = [{ loc: '/services', priority: '0.8' }];
  for (const c of cats) {
    const all = await searchService.search({ category: c.category_id, page: 1, limit: 1 });
    if (!all.total) continue;
    out.push({ loc: `/services/${c.slug}`, priority: '0.8' });
    for (const city of CITIES) {
      const r = await searchService.search({ category: c.category_id, city, page: 1, limit: 1 });
      if (r.total) out.push({ loc: `/services/${c.slug}/${slug(city)}`, priority: '0.7' });
    }
  }
  return out;
}

module.exports = router;
module.exports.sitemapEntries = sitemapEntries;
module.exports.slug = slug;

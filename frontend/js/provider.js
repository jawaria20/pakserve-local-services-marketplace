// frontend/js/provider.js
// Provider profile page: /provider.html?id=37
// One call to /api/providers/:id gives the whole public profile (never email, phone or CNIC).

import { renderLayout } from './layout.js';
import { api, ApiError } from './api.js';
import { esc, icon, initials, rupees, categoryIcon } from './ui.js';
import { stars, AVATAR_COLOURS } from './provider-card.js';

renderLayout();

const $ = (sel) => document.querySelector(sel);
const loadingBox = $('[data-profile-loading]');
const profileBox = $('[data-profile]');
const missingBox = $('[data-profile-missing]');

const id = Number.parseInt(new URLSearchParams(location.search).get('id'), 10);

// ---------- helpers ----------
const cleanName = (n) => n.replace(/\s*\(demo\)\s*/i, '').trim();
const isDemo = (n) => /\(demo\)/i.test(n);
const monthYear = (s) => new Date(s.replace(' ', 'T')).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

function setMeta(name, value, attr = 'name') {
  const el = document.querySelector(`meta[${attr}="${name}"]`);
  if (el) el.setAttribute('content', value);
}

function showMissing(kind) {
  loadingBox.hidden = true;
  profileBox.hidden = true;
  missingBox.hidden = false;
  if (kind === 'network') {
    $('[data-missing-title]').textContent = 'Could not load this profile';
    $('[data-missing-text]').textContent = 'Please check your internet connection and try again.';
    const retry = $('[data-retry]');
    retry.hidden = false;
    retry.onclick = () => location.reload();
  }
  document.title = 'Provider not found | PakServe';
  setMeta('robots', 'noindex');
  if (!document.querySelector('meta[name="robots"]')) {
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.append(m);
  }
}

// ---------- Section 1: profile header + about ----------
function renderHeader(p, parentOf) {
  const name = cleanName(p.full_name);
  const primary = p.categories.find(c => c.is_primary) || p.categories[0];
  const parent = primary ? parentOf.get(primary.category_id) : null;
  const iconName = categoryIcon(parent?.name);
  const photo = p.portfolio[0]?.url;
  const colour = AVATAR_COLOURS[p.provider_id % AVATAR_COLOURS.length];

  // Photo (first work photo) or coloured initials
  $('[data-avatar]').innerHTML = photo
    ? `<img class="pc-avatar" src="${esc(photo)}" alt="" width="120" height="120">`
    : `<span class="pc-avatar" style="--av:${colour}" aria-hidden="true">${esc(initials(name))}</span>`;

  $('[data-name]').textContent = name;
  $('[data-demo]').hidden = !isDemo(p.full_name);
  $('[data-service]').innerHTML = primary
    ? `<span class="pc-service-icon" data-icon="${iconName}">${icon(iconName)}</span>${esc(primary.name)}`
    : '';

  $('[data-rating]').innerHTML = p.review_count > 0
    ? `<span class="pro-stars" aria-hidden="true">${stars(p.avg_rating)}</span>
       <b>${p.avg_rating.toFixed(1)}</b><span class="muted">(${p.review_count} ${p.review_count === 1 ? 'review' : 'reviews'})</span>
       <span class="visually-hidden">Rated ${p.avg_rating.toFixed(1)} out of 5 from ${p.review_count} reviews</span>`
    : `<span class="pro-new">${icon('sparkles')}New</span><span class="muted">No reviews yet</span>`;

  const facts = [
    { icon: 'map-pin', label: 'Works in', value: p.service_areas.join(', ') || p.city },
    { icon: 'briefcase', label: 'Experience', value: `${p.experience_years} ${p.experience_years === 1 ? 'year' : 'years'}` },
    p.availability ? { icon: 'clock', label: 'Available', value: p.availability } : null,
    { icon: 'calendar', label: 'On PakServe since', value: monthYear(p.member_since) }
  ].filter(Boolean);
  $('[data-facts]').innerHTML = facts.map(f =>
    `<li>${icon(f.icon)}<span><small>${f.label}</small>${esc(f.value)}</span></li>`).join('');

  $('[data-about]').textContent = p.description || `${name} offers ${primary ? primary.name.toLowerCase() : 'services'} in ${p.city}.`;
  $('[data-tags]').innerHTML = p.categories.map(c => `<li>${esc(c.name)}</li>`).join('');

  const from = Math.min(...p.listings.map(l => l.price_min));
  $('[data-from]').innerHTML = `<small>Starting from</small><b>${esc(rupees(from))}</b>`;

  // Breadcrumb: Home > Find services > Plumbing > Imran Hussain
  const crumbCat = $('[data-crumb-category]');
  if (parent) {
    crumbCat.hidden = false;
    crumbCat.innerHTML = `<a href="/search.html?category=${parent.category_id}">${esc(parent.name)}</a>`;
  }
  $('[data-crumb-name]').textContent = name;

  // SEO: the provider's own title, description and canonical link
  const service = primary ? primary.name.replace(/\s*\(.*\)$/, '') : 'Service provider';
  const title = `${name}, ${service} in ${p.city} | PakServe`;
  const desc = `${name}: ${service.toLowerCase()} in ${p.service_areas.join(', ') || p.city}. ${p.experience_years} years experience, from ${rupees(from)}. Approved on PakServe. Book online and pay after the job.`;
  document.title = title;
  setMeta('description', desc);
  setMeta('og:title', title, 'property');
  setMeta('og:description', desc, 'property');
  const canonical = document.querySelector('link[rel="canonical"]');
  canonical.href = `${location.origin}/provider.html?id=${p.provider_id}`;

  loadingBox.hidden = true;
  missingBox.hidden = true;
  profileBox.hidden = false;
}

// ---------- Start ----------
async function start() {
  if (!Number.isInteger(id) || id < 1) return showMissing('notfound');
  try {
    const [p, parents] = await Promise.all([
      api(`/api/providers/${id}`),
      api('/api/categories').catch(() => [])    // only for icons and the breadcrumb
    ]);
    const parentOf = new Map();   // subcategory id -> main category
    parents.forEach(parent => parent.subcategories.forEach(s => parentOf.set(s.category_id, parent)));
    renderHeader(p, parentOf);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) return showMissing('notfound');
    showMissing('network');
  }
}
start();

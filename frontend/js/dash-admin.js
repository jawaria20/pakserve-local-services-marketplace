// frontend/js/dash-admin.js
// Admin dashboard: approve / reject providers, profile reports, hide
// reviews, suspend users, see all bookings and the activity log.
// Every decision with a reason goes into the audit log (backend).

import { api } from './api.js';
import { esc, icon, rupees, toast } from './ui.js';
import { $, $$, statusBadge, formatWhen, stars, emptyState, pager, askReason, askConfirm, priceRange } from './dash-common.js';

const TABS = [
  ['providers', 'briefcase', 'Providers'],
  ['reports', 'flag', 'Reports'],
  ['reviews', 'star', 'Reviews'],
  ['listings', 'store', 'Listings'],
  ['categories', 'dashboard', 'Categories'],
  ['users', 'users', 'Users'],
  ['bookings', 'calendar-check', 'Bookings'],
  ['payments', 'wallet', 'Payments'],
  ['log', 'shield-check', 'Activity log']
];
const REASONS = {
  wrong_information: 'Wrong information', fake_profile: 'Fake profile', rude_or_unsafe: 'Rude or unsafe',
  spam: 'Spam or advertising', other: 'Something else'
};
const ACTIONS = {
  approve_provider: 'Approved provider', reject_provider: 'Rejected provider', suspend_user: 'Suspended user',
  reactivate_user: 'Reactivated user', hide_review: 'Hid review', unhide_review: 'Showed review',
  resolve_report: 'Resolved report', create_category: 'Added category', update_category: 'Changed category',
  activate_category: 'Switched category on', deactivate_category: 'Switched category off',
  hide_listing: 'Took listing down', unhide_listing: 'Showed listing again'
};

const st = {
  tab: 'providers',
  providers: { status: 'pending', q: '', page: 1 },
  reports: { status: 'open' },
  reviews: { hidden: '', page: 1 },
  users: { role: '', active: '', q: '', page: 1 },
  bookings: { status: '', from: '', to: '', page: 1 },
  listings: { status: '', q: '', page: 1 },
  payments: { status: '', page: 1 },
  categories: {},
  log: { page: 1 }
};
let root, me, stats, openReports = 0;

// ---------- frame ----------
function frame() {
  const first = String(me.full_name).split(/\s+/)[0];
  root.innerHTML = `
    <section class="db-top db-top-admin">
      <div class="container db-top-inner">
        <div>
          <p class="db-kicker"><span lang="ur" dir="rtl">انتظامیہ</span> · Admin dashboard</p>
          <h1>Hello, ${esc(first)}</h1>
          <p class="db-top-text">Check new providers, reports and reviews. Every decision is saved in the activity log.</p>
        </div>
      </div>
    </section>
    <section class="db-body">
      <div class="container">
        <div class="db-stats db-stats-6" data-stats></div>
        <div class="db-tabs db-tabs-scroll" role="tablist" aria-label="Admin sections">
          ${TABS.map(([k, ic, label]) => `<button type="button" role="tab" class="db-tab" data-tab="${k}">${icon(ic)}${label}<span class="db-tab-count" data-count="${k}"></span></button>`).join('')}
        </div>
        <div data-pane aria-live="polite"></div>
      </div>
    </section>`;
}

async function loadStats() {
  const [s, reports] = await Promise.all([api('/api/admin/stats'), api('/api/admin/reports?status=open')]);
  stats = s; openReports = reports.length;
  const cards = [
    ['clock', 'gold', s.pending_providers, 'Providers waiting', 'providers'],
    ['flag', 'danger', openReports, 'Open reports', 'reports'],
    ['briefcase', 'info', s.providers, 'Providers', 'providers-all'],
    ['users', 'info', s.consumers, 'Customers', 'users'],
    ['calendar-check', 'success', `${s.open_bookings} / ${s.completed_bookings}`, 'Bookings open / done', 'bookings'],
    ['star-solid', 'gold', s.reviews, s.hidden_reviews ? `Reviews · ${s.hidden_reviews} hidden` : 'Reviews', 'reviews']
  ];
  $('[data-stats]', root).innerHTML = cards.map(([ic, tone, n, label, go]) => `
    <button type="button" class="db-stat db-stat-${tone}" data-stat="${go}">
      <span class="db-stat-icon">${icon(ic)}</span><span><b>${esc(String(n))}</b><small>${esc(label)}</small></span></button>`).join('');
  $('[data-count="providers"]', root).textContent = s.pending_providers || '';
  $('[data-count="reports"]', root).textContent = openReports || '';
}

function chips(name, options, current) {
  return `<div class="db-filters" role="group">${options.map(([v, label]) =>
    `<button type="button" class="db-filter ${current === v ? 'is-on' : ''}" data-set="${name}" data-value="${v}" aria-pressed="${current === v}">${esc(label)}</button>`).join('')}</div>`;
}
function searchBox(value, placeholder) {
  return `<form class="db-search" data-search role="search">
    ${icon('search')}<input class="input" name="q" value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}">
    <button type="submit" class="btn btn-sm btn-primary">Search</button></form>`;
}
function table(head, rows) {
  return `<div class="db-table-wrap"><table class="db-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

// ---------- providers ----------
const PSTATUS = { pending: ['gold', 'clock', 'Waiting'], approved: ['success', 'badge-check', 'Approved'], rejected: ['danger', 'alert', 'Rejected'] };
function pBadge(p) {
  if (!p.is_active) return `<span class="db-badge db-badge-muted">${icon('lock')}Suspended</span>`;
  const [tone, ic, label] = PSTATUS[p.status] || PSTATUS.pending;
  return `<span class="db-badge db-badge-${tone}">${icon(ic)}${label}</span>`;
}

async function paneProviders() {
  const f = st.providers;
  const q = new URLSearchParams({ page: f.page, limit: 10 });
  if (f.status) q.set('status', f.status);
  if (f.q) q.set('q', f.q);
  const data = await api(`/api/admin/providers?${q}`);
  const rows = data.results.map(p => `
    <article class="ad-row" data-provider="${p.provider_id}">
      <span class="ad-avatar">${esc(p.full_name.charAt(0))}</span>
      <div class="ad-row-main">
        <b>${esc(p.full_name)}</b>
        <small>${esc(p.primary_service || 'No service chosen yet')} · ${esc(p.city || '')} · ${p.experience_years} yrs · ${p.active_listings} listing${p.active_listings === 1 ? '' : 's'}</small>
        <small>${esc(p.email)}${p.is_verified ? '' : ' · <span class="ad-warn">email not verified</span>'} · joined ${esc(formatWhen(p.created_at, { time: false }))}</small>
      </div>
      ${pBadge(p)}
      <button type="button" class="btn btn-sm ${p.status === 'pending' ? 'btn-primary' : 'btn-outline'}" data-open-provider="${p.provider_id}">${p.status === 'pending' ? 'Review' : 'View'}</button>
    </article>`);
  return `
    <div class="db-toolbar">
      ${chips('providers.status', [['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['', 'All']], f.status)}
      ${searchBox(f.q, 'Name, email or CNIC')}
    </div>
    ${rows.length ? `<div class="ad-list">${rows.join('')}</div>${pager(data.page, data.pages)}`
      : emptyState('check-circle', f.status === 'pending' ? 'No providers waiting' : 'No providers found', f.status === 'pending' ? 'All new providers have been checked.' : 'Try another filter or search.')}`;
}

async function openProvider(id) {
  const p = await api(`/api/admin/providers/${id}`);
  const dlg = document.createElement('dialog');
  dlg.className = 'ad-drawer';
  const listings = p.listings.length ? p.listings.map(l => `<li><span>${esc(l.title)}</span><b>${esc(priceRange({ price_min: Number(l.price_min), price_max: Number(l.price_max) }))}</b>${l.is_active ? '' : '<small>hidden</small>'}</li>`).join('') : '<li class="db-muted">No services with prices yet</li>';
  const photos = p.portfolio.length ? `<ul class="ad-photos">${p.portfolio.map(ph => `<li><img src="${esc(ph.url || `/uploads/${ph.file_path}`)}" alt="${esc(ph.caption || 'Photo')}" loading="lazy"></li>`).join('')}</ul>` : '<p class="db-muted">No photos yet</p>';
  dlg.innerHTML = `
    <div class="ad-drawer-inner">
      <header class="ad-drawer-head">
        <span class="ad-avatar ad-avatar-lg">${esc(p.full_name.charAt(0))}</span>
        <div><h2>${esc(p.full_name)}</h2>${pBadge(p)}</div>
        <button type="button" class="ad-x" data-close aria-label="Close">${icon('close')}</button>
      </header>
      ${p.status === 'rejected' && p.rejection_reason ? `<p class="alert alert-danger">${icon('alert')}<span>Rejected: ${esc(p.rejection_reason)}</span></p>` : ''}
      <section><h3>Identity and contact</h3>
        <dl class="ad-dl">
          <div><dt>CNIC</dt><dd>${esc(p.cnic)}</dd></div>
          <div><dt>Phone</dt><dd>${esc(p.phone)}</dd></div>
          <div><dt>Email</dt><dd>${esc(p.email)} ${p.is_verified ? `<span class="ad-ok">${icon('check')}verified</span>` : '<span class="ad-warn">not verified</span>'}</dd></div>
          <div><dt>City</dt><dd>${esc(p.city || '')}</dd></div>
          <div><dt>Experience</dt><dd>${p.experience_years} years</dd></div>
          <div><dt>Joined</dt><dd>${esc(formatWhen(p.created_at, { time: false }))}</dd></div>
        </dl>
        <p class="ad-hint">${icon('info')}Check the CNIC format and that the details look real. PakServe does not verify CNICs with NADRA, so the profile shows "Approved", not "Verified".</p>
      </section>
      <section><h3>About</h3><p>${p.description ? esc(p.description) : '<span class="db-muted">Not written yet</span>'}</p></section>
      <section><h3>Services and cities</h3>
        <div class="ad-tags">${p.categories.map(c => `<span class="${c.is_primary ? 'is-main' : ''}">${c.is_primary ? icon('star-solid') : ''}${esc(c.name)}</span>`).join('') || '<span class="db-muted">None yet</span>'}</div>
        <div class="ad-tags">${p.service_areas.map(c => `<span>${icon('map-pin')}${esc(c)}</span>`).join('')}</div>
      </section>
      <section><h3>Prices</h3><ul class="ad-listings">${listings}</ul></section>
      <section><h3>Photos</h3>${photos}</section>
      <footer class="ad-drawer-foot">
        ${p.status === 'pending' ? `<button type="button" class="btn btn-primary" data-decide="approve">${icon('check')}Approve</button>
          <button type="button" class="btn btn-ghost db-danger-text" data-decide="reject">Reject…</button>` : ''}
        ${p.status === 'approved' ? `<a class="btn btn-outline" href="/provider.html?id=${p.provider_id}" target="_blank" rel="noopener">${icon('eye')}Public profile</a>
          <small class="ad-foot-note">To stop this provider, suspend the account in the Users tab.</small>` : ''}
        ${p.status === 'rejected' ? '<small class="ad-foot-note">Waiting for the provider to fix the profile and ask for a new check.</small>' : ''}
      </footer>
    </div>`;
  document.body.append(dlg);
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  $$('[data-decide]', dlg).forEach(b => b.addEventListener('click', async () => {
    let body;
    if (b.dataset.decide === 'approve') {
      if (!await askConfirm({ title: `Approve ${p.full_name}?`, text: 'Customers will be able to find and book this provider. The provider gets a notification.', confirm: 'Approve' })) return;
    } else {
      const reason = await askReason({ title: `Reject ${p.full_name}?`, text: 'The provider sees this reason and can fix the profile and ask again.', min: 10, confirm: 'Reject', placeholder: 'e.g. Please add a clear photo and prices for your services.' });
      if (reason === null) return;
      body = { reason };
    }
    try {
      await api(`/api/admin/providers/${p.provider_id}/${b.dataset.decide}`, { method: 'POST', body });
      toast(b.dataset.decide === 'approve' ? `${p.full_name} is approved.` : `${p.full_name} was rejected. They have been told why.`);
      dlg.close();
      await refresh();
    } catch (err) { toast(err.message, 'danger'); }
  }));
  dlg.showModal();
}

// ---------- reports ----------
async function paneReports() {
  const list = await api(`/api/admin/reports${st.reports.status ? `?status=${st.reports.status}` : ''}`);
  const rows = list.map(r => `
    <article class="ad-row ad-report ${r.status === 'open' ? 'is-open' : ''}" data-report="${r.report_id}">
      <span class="ad-avatar ad-avatar-flag">${icon('flag')}</span>
      <div class="ad-row-main">
        <b>${esc(REASONS[r.reason] || r.reason)} · <a href="/provider.html?id=${r.provider_id}" target="_blank" rel="noopener">${esc(r.provider_name)}</a></b>
        ${r.details ? `<p>“${esc(r.details)}”</p>` : ''}
        <small>Report #${r.report_id} by ${esc(r.reporter_name)} (${esc(r.reporter_email)}) · ${esc(formatWhen(r.created_at))}</small>
        ${r.status === 'resolved' ? `<small class="ad-ok">${icon('check')}Resolved ${esc(formatWhen(r.resolved_at, { time: false }))}${r.admin_note ? `: ${esc(r.admin_note)}` : ''}</small>` : ''}
      </div>
      ${r.status === 'open' ? `<div class="ad-row-btns">
        <button type="button" class="btn btn-sm btn-outline" data-open-provider="${r.provider_id}">Check profile</button>
        <button type="button" class="btn btn-sm btn-primary" data-resolve="${r.report_id}">Mark resolved</button></div>` : ''}
    </article>`);
  return `<div class="db-toolbar">${chips('reports.status', [['open', 'Open'], ['resolved', 'Resolved'], ['', 'All']], st.reports.status)}</div>
    ${rows.length ? `<div class="ad-list">${rows.join('')}</div>` : emptyState('flag', st.reports.status === 'open' ? 'No open reports' : 'No reports', 'When a customer reports a provider profile, it shows here.')}`;
}

// ---------- reviews ----------
async function paneReviews() {
  const f = st.reviews;
  const q = new URLSearchParams({ page: f.page, limit: 10 });
  if (f.hidden) q.set('hidden', f.hidden);
  const data = await api(`/api/admin/reviews?${q}`);
  const rows = data.results.map(r => `
    <article class="ad-row ${r.is_hidden ? 'is-hidden' : ''}" data-review="${r.review_id}">
      <div class="ad-row-main">
        <b>${stars(r.rating)} ${esc(r.consumer_name)} → ${esc(r.provider_name)}</b>
        <p>${r.comment ? `“${esc(r.comment)}”` : '<span class="db-muted">No comment</span>'}</p>
        ${r.provider_response ? `<p class="ad-reply"><b>Reply:</b> ${esc(r.provider_response)}</p>` : ''}
        <small>Booking #${r.booking_id} · ${esc(formatWhen(r.created_at, { time: false }))}</small>
        ${r.is_hidden ? `<small class="ad-warn">Hidden by ${esc(r.hidden_by || 'admin')}: ${esc(r.hidden_reason || '')}</small>` : ''}
      </div>
      <button type="button" class="btn btn-sm ${r.is_hidden ? 'btn-outline' : 'btn-ghost db-danger-text'}" data-hide="${r.review_id}" data-hidden="${r.is_hidden}">${r.is_hidden ? 'Show again' : 'Hide…'}</button>
    </article>`);
  return `<div class="db-toolbar">${chips('reviews.hidden', [['', 'All'], ['false', 'Shown'], ['true', 'Hidden']], f.hidden)}</div>
    ${rows.length ? `<div class="ad-list">${rows.join('')}</div>${pager(data.page, data.pages)}` : emptyState('star', 'No reviews', 'Reviews appear here after customers rate completed jobs.')}`;
}

// ---------- users ----------
async function paneUsers() {
  const f = st.users;
  const q = new URLSearchParams({ page: f.page, limit: 15 });
  for (const k of ['role', 'active', 'q']) if (f[k]) q.set(k, f[k]);
  const data = await api(`/api/admin/users?${q}`);
  const roleName = { consumer: 'Customer', provider: 'Provider', admin: 'Admin' };
  const rows = data.results.map(u => `<tr>
    <td><b>${esc(u.full_name)}</b><small>${esc(u.email)}</small></td>
    <td>${roleName[u.role] || u.role}</td>
    <td>${esc(u.phone || '')}</td>
    <td>${esc(u.city || '')}</td>
    <td>${u.is_active ? `<span class="db-badge db-badge-success">${icon('check')}Active</span>` : `<span class="db-badge db-badge-muted">${icon('lock')}Suspended</span>`}
        ${u.is_verified ? '' : '<small class="ad-warn">email not verified</small>'}</td>
    <td>${u.role === 'admin' || u.user_id === me.user_id ? '' : u.is_active
      ? `<button type="button" class="btn btn-sm btn-ghost db-danger-text" data-suspend="${u.user_id}" data-name="${esc(u.full_name)}">Suspend…</button>`
      : `<button type="button" class="btn btn-sm btn-outline" data-reactivate="${u.user_id}" data-name="${esc(u.full_name)}">Reactivate</button>`}</td>
  </tr>`);
  return `<div class="db-toolbar">
      ${chips('users.role', [['', 'Everyone'], ['consumer', 'Customers'], ['provider', 'Providers'], ['admin', 'Admins']], f.role)}
      ${chips('users.active', [['', 'Any'], ['true', 'Active'], ['false', 'Suspended']], f.active)}
      ${searchBox(f.q, 'Name or email')}
    </div>
    ${rows.length ? table(['Name', 'Role', 'Phone', 'City', 'Status', ''], rows) + pager(data.page, data.pages) : emptyState('users', 'No users found', 'Try another filter or search.')}`;
}

// ---------- bookings ----------
async function paneBookings() {
  const f = st.bookings;
  const q = new URLSearchParams({ page: f.page, limit: 15 });
  if (f.status) q.set('status', f.status);
  if (f.from) q.set('from', f.from);
  if (f.to) q.set('to', f.to);
  const data = await api(`/api/admin/bookings?${q}`);
  const rows = data.results.map(b => `<tr>
    <td><b>#${b.booking_id}</b></td>
    <td>${esc(b.listing.title)}<small>${esc(b.listing.category)}</small></td>
    <td>${esc(b.consumer.name)}</td>
    <td>${esc(b.provider.name)}</td>
    <td>${esc(formatWhen(b.preferred_datetime))}</td>
    <td>${statusBadge(b.status)}${b.review ? `<small>${stars(b.review.rating)}</small>` : ''}</td>
  </tr>`);
  return `<div class="db-toolbar">${chips('bookings.status', [['', 'All'], ['pending', 'New'], ['accepted', 'Accepted'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['cancelled', 'Cancelled']], f.status)}
      <form class="ad-dates" data-dates aria-label="Filter by job date">
        <label>From<input class="input" type="date" name="from" value="${esc(f.from)}"></label>
        <label>To<input class="input" type="date" name="to" value="${esc(f.to)}"></label>
        <button type="submit" class="btn btn-sm btn-primary">Show</button>
        ${f.from || f.to ? '<button type="button" class="btn btn-sm btn-ghost" data-clear-dates>Clear dates</button>' : ''}
      </form></div>
    <p class="ad-hint">${icon('info')}Dates are the day of the job. ${data.total} booking${data.total === 1 ? '' : 's'} found.</p>
    ${rows.length ? table(['#', 'Service', 'Customer', 'Provider', 'When', 'Status'], rows) + pager(data.page, data.pages) : emptyState('calendar', 'No bookings', 'Bookings appear here when customers book providers.')}`;
}


// ---------- listings (FR-ADMIN-04) ----------
async function paneListings() {
  const f = st.listings;
  const q = new URLSearchParams({ page: f.page, limit: 12 });
  if (f.status) q.set('status', f.status);
  if (f.q) q.set('q', f.q);
  const data = await api(`/api/admin/listings?${q}`);
  const badge = (l) => l.admin_hidden ? `<span class="db-badge db-badge-danger">${icon('lock')}Taken down</span>`
    : !l.is_active ? `<span class="db-badge db-badge-muted">${icon('eye-off')}Off by provider</span>`
    : l.provider_status !== 'approved' ? `<span class="db-badge db-badge-gold">${icon('clock')}Provider not approved</span>`
    : `<span class="db-badge db-badge-success">${icon('check')}Live</span>`;
  const rows = data.results.map(l => `
    <article class="ad-row ${l.admin_hidden ? 'is-hidden' : ''}">
      <span class="ad-avatar">${icon('store')}</span>
      <div class="ad-row-main">
        <b>${esc(l.title)} <span class="ad-price">${esc(priceRange(l))}</span></b>
        <small>${esc(l.category)} · <a href="/provider.html?id=${l.provider_id}" target="_blank" rel="noopener">${esc(l.provider_name)}</a> · ${esc(l.city || '')}${l.duration_estimate ? ` · ${esc(l.duration_estimate)}` : ''}</small>
        ${l.description ? `<p>${esc(l.description.length > 160 ? l.description.slice(0, 157) + '…' : l.description)}</p>` : ''}
        ${l.admin_hidden ? `<small class="ad-warn">Reason: ${esc(l.admin_hidden_reason || '')}</small>` : ''}
      </div>
      ${badge(l)}
      ${l.admin_hidden
        ? `<button type="button" class="btn btn-sm btn-outline" data-unhide-listing="${l.listing_id}" data-title="${esc(l.title)}">Show again</button>`
        : `<button type="button" class="btn btn-sm btn-ghost db-danger-text" data-hide-listing="${l.listing_id}" data-title="${esc(l.title)}">Take down…</button>`}
    </article>`);
  return `<div class="db-toolbar">
      ${chips('listings.status', [['', 'All'], ['live', 'Live'], ['off', 'Off by provider'], ['hidden', 'Taken down']], f.status)}
      ${searchBox(f.q, 'Service, provider or category')}
    </div>
    <p class="ad-hint">${icon('info')}Take down a service that has wrong prices, misleading words or breaks the rules. The provider is told why and cannot switch it back on until you show it again.</p>
    ${rows.length ? `<div class="ad-list">${rows.join('')}</div>${pager(data.page, data.pages)}`
      : emptyState('store', 'No listings found', 'Try another filter or search.')}`;
}

// ---------- categories (FR-ADMIN-07) ----------
async function paneCategories() {
  const cats = await api('/api/admin/categories');
  const blocks = cats.map(p => `
    <section class="ad-cat ${p.is_active ? '' : 'ad-off'}">
      <header class="ad-cat-head">
        <b>${esc(p.name)}</b>
        <small>${p.subcategories.length} services · ${p.providers} providers</small>
        ${p.is_active ? '' : `<span class="db-badge db-badge-muted">${icon('eye-off')}Off</span>`}
        <span class="ad-cat-btns">
          <button type="button" class="btn btn-sm btn-outline" data-add-sub="${p.category_id}" data-name="${esc(p.name)}">${icon('plus')}Add service</button>
          <button type="button" class="btn btn-sm btn-ghost" data-rename-cat="${p.category_id}" data-name="${esc(p.name)}">${icon('pencil')}Rename</button>
          <button type="button" class="btn btn-sm btn-ghost ${p.is_active ? 'db-danger-text' : ''}" data-toggle-cat="${p.category_id}" data-on="${p.is_active ? 1 : 0}" data-name="${esc(p.name)}">${p.is_active ? 'Switch off…' : 'Switch on'}</button>
        </span>
      </header>
      <ul class="ad-cat-subs">${p.subcategories.map(c => `
        <li class="${c.is_active ? '' : 'is-off'}"><span title="${esc(c.name)}">${esc(c.name)}</span><small>${c.listings}</small>
          <button type="button" class="ad-link-btn" data-rename-cat="${c.category_id}" data-name="${esc(c.name)}">Rename</button>
          <button type="button" class="ad-link-btn ${c.is_active ? 'danger' : ''}" data-toggle-cat="${c.category_id}" data-on="${c.is_active ? 1 : 0}" data-name="${esc(c.name)}">${c.is_active ? 'Off' : 'On'}</button>
        </li>`).join('') || '<li class="db-muted">No services yet</li>'}</ul>
    </section>`);
  return `<div class="db-toolbar"><button type="button" class="btn btn-sm btn-primary" data-add-main>${icon('plus')}Add main category</button></div>
    <p class="ad-hint">${icon('info')}Categories are never deleted, because providers and bookings point to them. Switch one off to hide it from customers. The small number is how many listings use the service.</p>
    ${blocks.join('')}`;
}

// A small dialog with one text box (category names)
function askName({ title, text, value = '', confirm = 'Save' }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'db-dialog';
    dlg.innerHTML = `<form method="dialog" class="db-dialog-form" novalidate>
      <h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
      <label class="field"><span>Name</span><input class="input" name="name" maxlength="80" value="${esc(value)}" required>
        <small class="field-error" data-err></small></label>
      <div class="db-dialog-btns"><button type="button" class="btn btn-ghost" data-cancel>Go back</button><button type="submit" class="btn btn-primary">${esc(confirm)}</button></div>
    </form>`;
    document.body.append(dlg);
    const f = dlg.querySelector('form');
    let answer = null;
    dlg.querySelector('[data-cancel]').addEventListener('click', () => dlg.close());
    f.addEventListener('submit', e => {
      const v = f.name.value.trim();
      if (v.length < 2) { e.preventDefault(); dlg.querySelector('[data-err]').innerHTML = `${icon('alert', 'icon-sm')}Name must be 2 to 80 characters`; f.name.focus(); return; }
      answer = v;
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
    dlg.showModal();
    f.name.select();
  });
}

// ---------- payments (Module 14, read only) ----------
async function panePayments() {
  const f = st.payments;
  const q = new URLSearchParams({ page: f.page, limit: 15 });
  if (f.status) q.set('status', f.status);
  const d = await api(`/api/admin/payments?${q}`);
  const t = d.totals;
  const M = { jazzcash: 'JazzCash', easypaisa: 'Easypaisa', cash: 'Cash' };
  const SB = { requested: ['gold', 'clock', 'Waiting'], paid: ['success', 'check', 'Paid'], cancelled: ['muted', 'close', 'Withdrawn'] };
  const rows = d.results.map(p => { const [tone, ic, label] = SB[p.status]; return `<tr>
    <td><b>#${p.booking_id}</b><small>${esc(p.title)}</small></td>
    <td>${esc(p.consumer_name)}</td><td>${esc(p.provider_name)}</td>
    <td><b>${esc(rupees(p.amount))}</b>${p.platform_fee ? `<small>fee ${esc(rupees(p.platform_fee))}</small>` : ''}</td>
    <td>${p.method ? esc(M[p.method]) : '–'}${p.gateway_ref ? `<small>${esc(p.gateway_ref)}</small>` : ''}${p.is_test ? '<small class="ad-warn">test</small>' : ''}</td>
    <td><span class="db-badge db-badge-${tone}">${icon(ic)}${label}</span><small>${esc(formatWhen(p.paid_at || p.requested_at))}</small></td></tr>`; });
  return `<div class="db-stats db-stats-4 ad-money">
      <div class="db-stat db-stat-success"><span class="db-stat-icon">${icon('wallet')}</span><span><b>${esc(rupees(t.paid_total))}</b><small>Paid in total</small></span></div>
      <div class="db-stat db-stat-info"><span class="db-stat-icon">${icon('lock')}</span><span><b>${esc(rupees(t.online_total))}</b><small>Online · ${esc(rupees(t.cash_total))} cash</small></span></div>
      <div class="db-stat db-stat-gold"><span class="db-stat-icon">${icon('award')}</span><span><b>${esc(rupees(t.fees_total))}</b><small>PakServe fees (${d.fee_percent}% online)</small></span></div>
      <div class="db-stat db-stat-danger"><span class="db-stat-icon">${icon('clock')}</span><span><b>${esc(rupees(t.waiting_total))}</b><small>Waiting to be paid</small></span></div>
    </div>
    <div class="db-toolbar">${chips('payments.status', [['', 'All'], ['requested', 'Waiting'], ['paid', 'Paid'], ['cancelled', 'Withdrawn']], f.status)}</div>
    <p class="ad-hint">${icon('info')}${d.mode === 'sandbox' ? 'Online payment is in <b>TEST MODE</b>: no real money moves until a JazzCash / Easypaisa merchant account is connected.' : d.mode === 'off' ? 'Online payment is switched off. Customers pay in cash.' : 'Online payment is live.'} Cash is recorded when the provider confirms it.</p>
    ${rows.length ? table(['Booking', 'Customer', 'Provider', 'Amount', 'Method', 'Status'], rows) + pager(d.page, d.pages) : emptyState('wallet', 'No payments yet', 'Payments appear here when providers ask for payment.')}`;
}

// ---------- activity log ----------
async function paneLog() {
  const data = await api(`/api/admin/audit-log?page=${st.log.page}&limit=20`);
  const rows = data.results.map(l => `<tr>
    <td>${esc(formatWhen(l.created_at))}</td>
    <td><b>${esc(ACTIONS[l.action] || l.action)}</b></td>
    <td>${esc(l.target_type)} #${l.target_id}</td>
    <td>${esc(l.reason || '')}</td>
    <td>${esc(l.admin_name)}</td>
  </tr>`);
  return rows.length ? table(['When', 'Action', 'On', 'Reason', 'By'], rows) + pager(data.page, data.pages)
    : emptyState('shield-check', 'No activity yet', 'Admin decisions are listed here.');
}

const PANES = { providers: paneProviders, reports: paneReports, reviews: paneReviews, listings: paneListings, categories: paneCategories, users: paneUsers, bookings: paneBookings, payments: panePayments, log: paneLog };

async function paint() {
  $$('[data-tab]', root).forEach(t => {
    const on = t.dataset.tab === st.tab;
    t.classList.toggle('is-on', on);
    t.setAttribute('aria-selected', String(on));
  });
  const pane = $('[data-pane]', root);
  pane.classList.add('is-loading');
  try {
    pane.innerHTML = await PANES[st.tab]();
  } catch (err) {
    pane.innerHTML = emptyState('alert', 'Could not load this list', err.message);
  }
  pane.classList.remove('is-loading');
  history.replaceState(null, '', `#${st.tab}`);
}
async function refresh() {
  await loadStats();
  await paint();
}

// ---------- start ----------
export async function render(el, user) {
  root = el; me = user;
  frame();
  const h = location.hash.slice(1);
  if (PANES[h]) st.tab = h;
  await refresh();

  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-tab]');
    if (t) { st.tab = t.dataset.tab; await paint(); return; }
    const s = e.target.closest('[data-stat]');
    if (s) {
      const go = s.dataset.stat;
      if (go === 'providers') { st.tab = 'providers'; st.providers.status = 'pending'; st.providers.page = 1; }
      else if (go === 'providers-all') { st.tab = 'providers'; st.providers.status = ''; st.providers.page = 1; }
      else if (go === 'users') { st.tab = 'users'; st.users.role = 'consumer'; st.users.page = 1; }
      else st.tab = go;
      await paint();
      $('.db-tabs', root).scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const set = e.target.closest('[data-set]');
    if (set) {
      const [tab, key] = set.dataset.set.split('.');
      st[tab][key] = set.dataset.value;
      if ('page' in st[tab]) st[tab].page = 1;
      await paint(); return;
    }
    const pg = e.target.closest('[data-page]');
    if (pg) { st[st.tab].page = Number(pg.dataset.page); await paint(); return; }
    const op = e.target.closest('[data-open-provider]');
    if (op) { try { await openProvider(Number(op.dataset.openProvider)); } catch (err) { toast(err.message, 'danger'); } return; }


    const hl = e.target.closest('[data-hide-listing]');
    if (hl) {
      const reason = await askReason({ title: `Take down "${hl.dataset.title}"?`, text: 'It disappears from the provider\'s profile and search. The provider sees your reason.', min: 10, confirm: 'Take down', placeholder: 'e.g. The price range is not realistic, please correct it.' });
      if (reason === null) return;
      try { await api(`/api/admin/listings/${hl.dataset.hideListing}/hide`, { method: 'POST', body: { reason } }); toast('Listing taken down. The provider has been told.'); }
      catch (err) { toast(err.message, 'danger'); }
      await paint(); return;
    }
    const ul = e.target.closest('[data-unhide-listing]');
    if (ul) {
      if (!await askConfirm({ title: `Show "${ul.dataset.title}" again?`, text: 'Customers can see and book it again.', confirm: 'Show again' })) return;
      try { await api(`/api/admin/listings/${ul.dataset.unhideListing}/unhide`, { method: 'POST', body: {} }); toast('Listing is live again.'); }
      catch (err) { toast(err.message, 'danger'); }
      await paint(); return;
    }
    if (e.target.closest('[data-clear-dates]')) { st.bookings.from = ''; st.bookings.to = ''; st.bookings.page = 1; await paint(); return; }
    const am = e.target.closest('[data-add-main]');
    const as = e.target.closest('[data-add-sub]');
    if (am || as) {
      const name = await askName(am ? { title: 'Add a main category', text: 'e.g. Vehicle Services', confirm: 'Add' }
        : { title: `Add a service to ${as.dataset.name}`, text: 'Providers can then choose it and customers can search for it.', confirm: 'Add' });
      if (name === null) return;
      try { await api('/api/admin/categories', { method: 'POST', body: as ? { name, parent_id: Number(as.dataset.addSub) } : { name } }); toast(`"${name}" added.`); }
      catch (err) { toast(err.details && err.details.name ? err.details.name : err.message, 'danger'); }
      await paint(); return;
    }
    const rn = e.target.closest('[data-rename-cat]');
    if (rn) {
      const name = await askName({ title: `Rename "${rn.dataset.name}"`, value: rn.dataset.name });
      if (name === null || name === rn.dataset.name) return;
      try { await api(`/api/admin/categories/${rn.dataset.renameCat}`, { method: 'PATCH', body: { name } }); toast('Name changed.'); }
      catch (err) { toast(err.details && err.details.name ? err.details.name : err.message, 'danger'); }
      await paint(); return;
    }
    const tc = e.target.closest('[data-toggle-cat]');
    if (tc) {
      const on = tc.dataset.on === '1';
      let reason;
      if (on) {
        reason = await askReason({ title: `Switch off "${tc.dataset.name}"?`, text: 'Customers stop seeing it in search and menus. Providers keep their data. You can switch it on again.', min: 0, max: 255, confirm: 'Switch off', placeholder: 'Optional note for the activity log' });
        if (reason === null) return;
      }
      try {
        await api(`/api/admin/categories/${tc.dataset.toggleCat}`, { method: 'PATCH', body: on ? { is_active: false, ...(reason ? { reason } : {}) } : { is_active: true } });
        toast(on ? 'Switched off.' : 'Switched on.');
      } catch (err) { toast(err.message, 'danger'); }
      await paint(); return;
    }
    const rs = e.target.closest('[data-resolve]');
    if (rs) {
      const note = await askReason({ title: `Resolve report #${rs.dataset.resolve}?`, text: 'Write what you checked or did (optional). It is saved in the activity log.', label: 'Note', min: 0, max: 200, confirm: 'Mark resolved', tone: 'primary', placeholder: 'e.g. Checked the profile, details are correct.' });
      if (note === null) return;
      try { await api(`/api/admin/reports/${rs.dataset.resolve}/resolve`, { method: 'POST', body: note ? { note } : {} }); toast('Report resolved.'); }
      catch (err) { toast(err.message, 'danger'); }
      await refresh(); return;
    }
    const hd = e.target.closest('[data-hide]');
    if (hd) {
      const hidden = hd.dataset.hidden === 'true';
      try {
        if (hidden) {
          await api(`/api/admin/reviews/${hd.dataset.hide}/unhide`, { method: 'POST' });
          toast('Review is shown again.');
        } else {
          const reason = await askReason({ title: 'Hide this review?', text: 'It disappears from the provider\'s profile and rating. The data is kept.', min: 10, confirm: 'Hide review', placeholder: 'e.g. Abusive language / not about the job' });
          if (reason === null) return;
          await api(`/api/admin/reviews/${hd.dataset.hide}/hide`, { method: 'POST', body: { reason } });
          toast('Review hidden.');
        }
      } catch (err) { toast(err.message, 'danger'); }
      await refresh(); return;
    }
    const su = e.target.closest('[data-suspend]');
    if (su) {
      const reason = await askReason({ title: `Suspend ${su.dataset.name}?`, text: 'They cannot log in, and a provider disappears from search. You can reactivate later.', min: 10, confirm: 'Suspend', placeholder: 'e.g. Many complaints about no-shows' });
      if (reason === null) return;
      try { await api(`/api/admin/users/${su.dataset.suspend}/suspend`, { method: 'POST', body: { reason } }); toast(`${su.dataset.name} is suspended.`); }
      catch (err) { toast(err.message, 'danger'); }
      await refresh(); return;
    }
    const re = e.target.closest('[data-reactivate]');
    if (re) {
      if (!await askConfirm({ title: `Reactivate ${re.dataset.name}?`, text: 'They can log in again.', confirm: 'Reactivate' })) return;
      try { await api(`/api/admin/users/${re.dataset.reactivate}/reactivate`, { method: 'POST', body: {} }); toast(`${re.dataset.name} is active again.`); }
      catch (err) { toast(err.message, 'danger'); }
      await refresh();
    }
  });

  window.addEventListener('hashchange', () => {
    const tab = location.hash.slice(1);
    if (PANES[tab] && tab !== st.tab) { st.tab = tab; paint(); }
  });

  root.addEventListener('submit', async e => {
    const d = e.target.closest('[data-dates]');
    if (d) {
      e.preventDefault();
      if (d.from.value && d.to.value && d.to.value < d.from.value) { toast('"To" date cannot be before the "From" date.', 'danger'); return; }
      st.bookings.from = d.from.value; st.bookings.to = d.to.value; st.bookings.page = 1;
      await paint(); return;
    }
    const f = e.target.closest('[data-search]');
    if (!f) return;
    e.preventDefault();
    st[st.tab].q = f.q.value.trim();
    st[st.tab].page = 1;
    await paint();
  });
}

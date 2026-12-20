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
  ['users', 'users', 'Users'],
  ['bookings', 'calendar-check', 'Bookings'],
  ['log', 'shield-check', 'Activity log']
];
const REASONS = {
  wrong_information: 'Wrong information', fake_profile: 'Fake profile', rude_or_unsafe: 'Rude or unsafe',
  spam: 'Spam or advertising', other: 'Something else'
};
const ACTIONS = {
  approve_provider: 'Approved provider', reject_provider: 'Rejected provider', suspend_user: 'Suspended user',
  reactivate_user: 'Reactivated user', hide_review: 'Hid review', unhide_review: 'Showed review',
  resolve_report: 'Resolved report', create_category: 'Added category', update_category: 'Changed category'
};

const st = {
  tab: 'providers',
  providers: { status: 'pending', q: '', page: 1 },
  reports: { status: 'open' },
  reviews: { hidden: '', page: 1 },
  users: { role: '', active: '', q: '', page: 1 },
  bookings: { status: '', page: 1 },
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
  const data = await api(`/api/admin/bookings?${q}`);
  const rows = data.results.map(b => `<tr>
    <td><b>#${b.booking_id}</b></td>
    <td>${esc(b.listing.title)}<small>${esc(b.listing.category)}</small></td>
    <td>${esc(b.consumer.name)}</td>
    <td>${esc(b.provider.name)}</td>
    <td>${esc(formatWhen(b.preferred_datetime))}</td>
    <td>${statusBadge(b.status)}${b.review ? `<small>${stars(b.review.rating)}</small>` : ''}</td>
  </tr>`);
  return `<div class="db-toolbar">${chips('bookings.status', [['', 'All'], ['pending', 'New'], ['accepted', 'Accepted'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['cancelled', 'Cancelled']], f.status)}</div>
    <p class="ad-hint">${icon('info')}Read only. Customers pay providers directly; PakServe does not handle money.</p>
    ${rows.length ? table(['#', 'Service', 'Customer', 'Provider', 'When', 'Status'], rows) + pager(data.page, data.pages) : emptyState('calendar', 'No bookings', 'Bookings appear here when customers book providers.')}`;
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

const PANES = { providers: paneProviders, reports: paneReports, reviews: paneReviews, users: paneUsers, bookings: paneBookings, log: paneLog };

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
    const f = e.target.closest('[data-search]');
    if (!f) return;
    e.preventDefault();
    st[st.tab].q = f.q.value.trim();
    st[st.tab].page = 1;
    await paint();
  });
}

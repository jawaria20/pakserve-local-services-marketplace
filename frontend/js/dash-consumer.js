// frontend/js/dash-consumer.js
// Customer dashboard: my bookings (with a simple progress line),
// cancel, call / WhatsApp the provider, and rate finished jobs.

import { api } from './api.js';
import { consumerPayment, payDialog } from './payments-ui.js';
import { esc, icon, rupees, toast } from './ui.js';
import {
  $, $$, STATUS, statusBadge, formatWhen, whenHint, priceRange, whatsappLink, stars,
  emptyState, pager, askReason, whileVisible
} from './dash-common.js';

const FILTERS = ['', 'pending', 'accepted', 'in_progress', 'completed', 'cancelled'];
const LABELS = { '': 'All', pending: 'Waiting', accepted: 'Accepted', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };
const view = { filter: '', page: 1 };
let root, me, counts = {}, toReview = 0;

// ---------- data ----------
async function loadCounts() {
  const [all, done] = await Promise.all([
    Promise.all(FILTERS.map(s => api(`/api/bookings?limit=1${s ? `&status=${s}` : ''}`))),
    api('/api/bookings?status=completed&limit=100')
  ]);
  counts = Object.fromEntries(FILTERS.map((s, i) => [s || 'all', all[i].total]));
  toReview = done.results.filter(b => b.can_review).length;
}

// ---------- frame ----------
function frame() {
  const first = String(me.full_name).split(/\s+/)[0];
  root.innerHTML = `
    <section class="db-top">
      <div class="container db-top-inner">
        <div>
          <p class="db-kicker"><span lang="ur" dir="rtl">السلام علیکم</span> · My PakServe</p>
          <h1>Welcome, ${esc(first)}</h1>
          <p class="db-top-text">Follow your bookings here. You pay after the job: online (JazzCash, Easypaisa) or in cash.</p>
        </div>
        <div class="db-top-btns">
          <a class="btn btn-gold" href="/search.html">${icon('search')}Book a service</a>
        </div>
      </div>
    </section>
    <section class="db-body">
      <div class="container">
        <div class="db-stats" data-stats></div>
        <div data-review-banner></div>

        <div class="db-cols">
          <div class="db-col-main">
            <div class="db-tabs db-tabs-single"><span class="db-tab is-on">${icon('calendar-check')}My bookings</span></div>
            <div class="db-filters" data-filters role="group" aria-label="Show bookings"></div>
            <div data-list aria-live="polite"></div>
          </div>
          <aside class="db-col-side">
            <div class="db-side-card">
              <h2>${icon('user')}My account</h2>
              <dl class="db-account">
                <div><dt>Name</dt><dd>${esc(me.full_name)}</dd></div>
                <div><dt>Email</dt><dd>${esc(me.email)}</dd></div>
                ${me.phone ? `<div><dt>Mobile</dt><dd>${esc(me.phone)}</dd></div>` : ''}
                ${me.city ? `<div><dt>City</dt><dd>${esc(me.city)}</dd></div>` : ''}
              </dl>
              <p class="db-side-note">Your mobile number is shared with a provider only after they accept your booking.</p>
            </div>
            <div class="db-side-card db-side-help">
              <h2>${icon('info')}How it works</h2>
              <ol class="db-how">
                <li><span><b>Send a request</b> to a provider</span></li>
                <li><span><b>Provider accepts</b>, you get their number</span></li>
                <li><span><b>Work is done</b>, you pay online or in cash</span></li>
                <li><span><b>Rate the job</b> to help others</span></li>
              </ol>
            </div>
          </aside>
        </div>
      </div>
    </section>`;
}

function paintStats() {
  const active = (counts.pending || 0) + (counts.accepted || 0) + (counts.in_progress || 0);
  const cards = [
    ['calendar-check', 'info', active, 'Active bookings', ''],
    ['clock', 'gold', counts.pending || 0, 'Waiting for reply', 'pending'],
    ['check-circle', 'success', counts.completed || 0, 'Completed', 'completed'],
    ['star-solid', 'gold', toReview, toReview === 1 ? 'Job to rate' : 'Jobs to rate', 'completed']
  ];
  $('[data-stats]', root).innerHTML = cards.map(([ic, tone, n, label, go]) => `
    <button type="button" class="db-stat db-stat-${tone}" data-stat="${go}">
      <span class="db-stat-icon">${icon(ic)}</span><span><b>${n}</b><small>${esc(label)}</small></span>
    </button>`).join('');
  $('[data-review-banner]', root).innerHTML = toReview ? `
    <div class="db-banner">
      <span class="db-banner-star">${icon('star-solid')}</span>
      <div class="db-banner-text"><b>How was the work?</b>
        <p>You have ${toReview} completed job${toReview === 1 ? '' : 's'} to rate. Your review helps other customers choose.</p></div>
      <button type="button" class="btn btn-primary" data-stat="completed">Rate now${icon('arrow-right')}</button>
    </div>` : '';
}

function paintFilters() {
  $('[data-filters]', root).innerHTML = FILTERS.map(s => `
    <button type="button" class="db-filter ${view.filter === s ? 'is-on' : ''}" data-filter="${s}" aria-pressed="${view.filter === s}">
      ${LABELS[s]}<span>${counts[s || 'all'] || 0}</span></button>`).join('');
}

// ---------- booking card ----------
// Simple progress line: Sent → Accepted → Started → Done
function progress(status) {
  if (status === 'cancelled') return '';
  const steps = [['Sent', 'pending'], ['Accepted', 'accepted'], ['Work started', 'in_progress'], ['Done', 'completed']];
  const at = steps.findIndex(s => s[1] === status);
  const finished = status === 'completed';
  return `<ol class="db-progress" aria-label="Booking progress">${steps.map(([label], i) =>
    `<li class="${i < at || finished ? 'is-done' : i === at ? 'is-now' : ''}"><span>${i <= at ? icon('check') : ''}</span>${label}</li>`).join('')}</ol>`;
}

function bookingCard(b) {
  const hint = whenHint(b.preferred_datetime);
  const phone = b.provider.phone;
  const wa = whatsappLink(phone, `Assalam-o-Alaikum, this is ${me.full_name} from PakServe about booking #${b.booking_id}.`);
  const profile = `/provider.html?id=${b.provider.provider_id}`;
  let note = '';
  if (b.status === 'pending') note = `<p class="db-note">${icon('clock')}Waiting for ${esc(b.provider.name)} to accept. Their phone number shows here after they accept.</p>`;
  if (b.status === 'cancelled') {
    const by = b.cancelled_by === 'consumer' ? 'you' : b.cancelled_by === 'provider' ? 'the provider' : 'PakServe';
    note = `<p class="db-note">${icon('info')}Cancelled by ${by}${b.cancel_reason ? `: “${esc(b.cancel_reason)}”` : '.'}</p>`;
  }
  if (b.status === 'completed' && b.review) note = `<p class="db-note">Your rating: ${stars(b.review.rating)}</p>`;

  const actions = [];
  if (b.can_review) actions.push(`<button type="button" class="btn btn-gold" data-review-btn>${icon('star-solid')}Rate this job</button>`);
  if (['pending', 'accepted'].includes(b.status)) actions.push(`<button type="button" class="btn btn-ghost db-danger-text" data-cancel-btn>Cancel booking</button>`);
  if (['completed', 'cancelled'].includes(b.status)) actions.push(`<a class="btn btn-outline" href="${profile}#book">${icon('calendar')}Book again</a>`);

  return `<article class="db-booking db-booking-${b.status}" data-booking="${b.booking_id}">
    <header class="db-booking-head">
      <span class="db-booking-id">#${b.booking_id}</span>
      ${statusBadge(b.status, b.status === 'pending' ? 'Waiting for reply' : undefined)}
      <span class="db-booking-age">Sent ${esc(formatWhen(b.created_at, { time: false }))}</span>
    </header>
    <div class="db-booking-body">
      <div class="db-booking-main">
        <h3>${esc(b.listing.title)}</h3>
        <p class="db-booking-cat">with <a href="${profile}">${esc(b.provider.name)}</a> · usual price ${esc(priceRange(b.listing))}</p>
        ${progress(b.status)}
        <dl class="db-facts">
          <div><dt>${icon('calendar')}When</dt><dd>${esc(formatWhen(b.preferred_datetime))}${hint ? ` <span class="db-when-hint">${hint}</span>` : ''}</dd></div>
          <div><dt>${icon('map-pin')}Address</dt><dd>${esc(b.service_address)}</dd></div>
          ${b.budget !== null ? `<div><dt>${icon('wallet')}Your budget</dt><dd>${esc(rupees(b.budget))}</dd></div>` : ''}
          ${b.job_description ? `<div class="db-wide"><dt>${icon('message-circle')}Job details</dt><dd>${esc(b.job_description)}</dd></div>` : ''}
        </dl>
        ${phone ? `<div class="db-contact">
          <a class="btn btn-sm btn-outline" href="tel:${esc(phone)}">${icon('phone')}Call ${esc(phone)}</a>
          ${wa ? `<a class="btn btn-sm db-wa" href="${esc(wa)}" target="_blank" rel="noopener">${icon('message-circle')}WhatsApp</a>` : ''}
        </div>` : ''}
        ${consumerPayment(b)}
        ${note}
      </div>
      ${actions.length ? `<div class="db-booking-actions">${actions.join('')}</div>` : ''}
    </div>
  </article>`;
}

async function paintList() {
  const q = new URLSearchParams({ page: view.page, limit: 10 });
  if (view.filter) q.set('status', view.filter);
  const data = await api(`/api/bookings?${q}`);
  const list = $('[data-list]', root);
  if (!data.results.length) {
    list.innerHTML = view.filter
      ? emptyState('calendar', `No ${LABELS[view.filter].toLowerCase()} bookings`, 'Choose "All" to see every booking.')
      : emptyState('search', 'No bookings yet', 'Find an approved electrician, plumber, tutor or other expert near you and send a request.',
          `<a class="btn btn-primary" href="/search.html">${icon('search')}Find services</a>`);
    return;
  }
  list.innerHTML = data.results.map(bookingCard).join('') + pager(data.page, data.pages);
}

async function refresh() {
  await loadCounts();
  paintStats(); paintFilters();
  await paintList();
}

// ---------- cancel ----------
async function cancel(id) {
  const reason = await askReason({
    title: `Cancel booking #${id}?`,
    text: 'The provider will be told. You can tell them why (optional).',
    min: 0, confirm: 'Cancel booking', placeholder: 'e.g. The problem is fixed now / I need a different day'
  });
  if (reason === null) return;
  try {
    await api(`/api/bookings/${id}/cancel`, { method: 'POST', body: reason ? { reason } : {} });
    toast('Booking cancelled. The provider has been told.');
  } catch (err) { toast(err.message, 'danger'); }
  await refresh();
}

// ---------- review ----------
const WORDS = ['', 'Very bad', 'Bad', 'OK', 'Good', 'Excellent'];
function reviewDialog(id, title, provider) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'db-dialog db-review-dialog';
    dlg.innerHTML = `<form method="dialog" class="db-dialog-form" novalidate>
      <h2>Rate the job</h2>
      <p>${esc(title)} · ${esc(provider)}</p>
      <fieldset class="db-rate"><legend>How many stars?</legend>
        <div class="db-rate-stars">${[1, 2, 3, 4, 5].map(n => `
          <label><input type="radio" name="rating" value="${n}"><span>${icon('star-solid')}</span><span class="visually-hidden">${n} star${n > 1 ? 's' : ''} – ${WORDS[n]}</span></label>`).join('')}
        </div>
        <p class="db-rate-word" data-word>Tap a star</p>
      </fieldset>
      <label class="field"><span>Your review <small>(optional)</small></span>
        <textarea class="textarea" name="comment" rows="3" maxlength="500" placeholder="Was the work good? Did they come on time? Was the price fair?"></textarea>
        <small class="db-count"><span data-n>0</span> / 500</small></label>
      <small class="field-error" data-err></small>
      <p class="db-small">Your first name and stars show on the provider's profile.</p>
      <div class="db-dialog-btns">
        <button type="button" class="btn btn-ghost" data-close>Later</button>
        <button type="submit" class="btn btn-primary" data-send>Send review</button>
      </div></form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form');
    const err = dlg.querySelector('[data-err]');
    const paint = n => {
      $$('.db-rate-stars label', dlg).forEach((l, i) => l.classList.toggle('is-on', i < n));
      dlg.querySelector('[data-word]').textContent = n ? WORDS[n] : 'Tap a star';
    };
    form.addEventListener('change', () => { paint(Number(form.rating.value)); err.innerHTML = ''; });
    $$('.db-rate-stars label', dlg).forEach((l, i) => {
      l.addEventListener('mouseenter', () => paint(i + 1));
      l.addEventListener('mouseleave', () => paint(Number(form.rating.value)));
    });
    form.comment.addEventListener('input', () => { dlg.querySelector('[data-n]').textContent = form.comment.value.length; });
    dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    let sent = false;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const rating = Number(form.rating.value);
      if (!rating) { err.innerHTML = `${icon('alert', 'icon-sm')}Please tap 1 to 5 stars`; return; }
      const btn = dlg.querySelector('[data-send]');
      btn.disabled = true;
      try {
        const body = { rating };
        if (form.comment.value.trim()) body.comment = form.comment.value.trim();
        await api(`/api/bookings/${id}/review`, { method: 'POST', body });
        sent = true;
        dlg.close();
      } catch (er) {
        btn.disabled = false;
        err.innerHTML = `${icon('alert', 'icon-sm')}${esc(er.message)}`;
      }
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(sent); });
    dlg.showModal();
    dlg.querySelector('input[name="rating"]').focus();
  });
}

// ---------- start ----------
export async function render(el, user) {
  root = el; me = user;
  frame();
  await refresh();

  root.addEventListener('click', async e => {
    const st = e.target.closest('[data-stat]');
    if (st) {
      view.filter = st.dataset.stat; view.page = 1;
      paintFilters(); await paintList();
      $('.db-tabs', root).scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const f = e.target.closest('[data-filter]');
    if (f) { view.filter = f.dataset.filter; view.page = 1; paintFilters(); await paintList(); return; }
    const pg = e.target.closest('[data-page]');
    if (pg) { view.page = Number(pg.dataset.page); await paintList(); $('.db-tabs', root).scrollIntoView({ behavior: 'smooth' }); return; }
    const card = e.target.closest('[data-booking]');
    if (!card) return;
    const id = Number(card.dataset.booking);
    if (e.target.closest('[data-cancel-btn]')) cancel(id);
    if (e.target.closest('[data-pay-btn]')) {
      try {
        const b = await api(`/api/bookings/${id}`);
        const receipt = await payDialog(b);
        if (receipt) { toast(`Paid ${rupees(receipt.amount)}. Receipt ${receipt.ref}.`); await refresh(); }
      } catch (er) { toast(er.message, 'danger'); }
    }
    if (e.target.closest('[data-review-btn]')) {
      const title = $('h3', card).textContent;
      const provider = $('.db-booking-cat a', card).textContent;
      if (await reviewDialog(id, title, provider)) {
        toast('Thank you! Your review is saved.');
        await refresh();
      }
    }
  });

  // Status changes by the provider show up by themselves
  whileVisible(async () => {
    if (document.querySelector('dialog[open]')) return;
    try { await refresh(); } catch { /* next minute */ }
  }, 60000);
}

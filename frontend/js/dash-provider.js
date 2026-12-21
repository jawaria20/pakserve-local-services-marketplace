// frontend/js/dash-provider.js
// Provider dashboard: booking requests and jobs, reviews, and how
// complete the profile is.

import { api } from './api.js';
import { providerPayment, askAmount } from './payments-ui.js';
import { esc, icon, rupees, toast } from './ui.js';
import {
  $, $$, STATUS, statusBadge, formatWhen, whenHint, priceRange, whatsappLink, stars,
  emptyState, pager, askReason, askConfirm, whileVisible
} from './dash-common.js';

const FILTERS = ['', 'pending', 'accepted', 'in_progress', 'completed', 'cancelled'];
const view = { filter: '', page: 1, tab: 'bookings' };
let root, me, profile, counts = {}, reviews = [];

// ---------- data ----------
async function loadCounts() {
  const all = await Promise.all(FILTERS.map(s => api(`/api/provider/bookings?limit=1${s ? `&status=${s}` : ''}`)));
  counts = Object.fromEntries(FILTERS.map((s, i) => [s || 'all', all[i].total]));
}
async function loadAll() {
  [profile, reviews] = await Promise.all([api('/api/provider/profile'), api('/api/provider/reviews'), loadCounts()]);
}

// ---------- page frame ----------
function frame() {
  const first = String(me.full_name).split(/\s+/)[0];
  root.innerHTML = `
    <section class="db-top">
      <div class="container db-top-inner">
        <div>
          <p class="db-kicker"><span lang="ur" dir="rtl">السلام علیکم</span> · Provider dashboard</p>
          <h1>Welcome, ${esc(first)}</h1>
          <p class="db-top-text" data-top-status></p>
        </div>
        <div class="db-top-btns">
          <a class="btn btn-gold" href="/provider-setup.html">${icon('pencil')}Edit my profile</a>
          <a class="btn btn-light" data-public href="/provider.html" target="_blank" rel="noopener" hidden>${icon('eye')}My public profile</a>
        </div>
      </div>
    </section>

    <section class="db-body">
      <div class="container">
        <div class="db-stats" data-stats></div>
        <div data-profile-banner></div>

        <div class="db-tabs" role="tablist" aria-label="Dashboard sections">
          <button type="button" role="tab" class="db-tab" data-tab="bookings">${icon('calendar-check')}Bookings</button>
          <button type="button" role="tab" class="db-tab" data-tab="reviews">${icon('star')}Reviews <span class="db-tab-count" data-review-count></span></button>
        </div>

        <div class="db-panel" data-panel="bookings">
          <div class="db-filters" data-filters role="group" aria-label="Show bookings"></div>
          <div data-list aria-live="polite"></div>
        </div>
        <div class="db-panel" data-panel="reviews" hidden>
          <div data-reviews></div>
        </div>
      </div>
    </section>`;
}

function paintTop() {
  const status = {
    approved: ['success', 'Your profile is approved. Customers can find and book you.'],
    pending: ['warning', 'Your profile is waiting for approval. Customers cannot book you yet.'],
    rejected: ['danger', `Your profile needs changes${profile.rejection_reason ? `: ${profile.rejection_reason}` : '.'}`],
    suspended: ['danger', 'Your profile is paused. Please contact PakServe support.']
  }[profile.status] || ['warning', ''];
  $('[data-top-status]', root).innerHTML = `<span class="db-dot db-dot-${status[0]}"></span>${esc(status[1])}`;
  const pub = $('[data-public]', root);
  pub.hidden = profile.status !== 'approved';
  pub.href = `/provider.html?id=${profile.provider_id}`;
}

function paintStats() {
  const upcoming = (counts.accepted || 0) + (counts.in_progress || 0);
  const rating = profile.review_count ? Number(profile.avg_rating).toFixed(1) : '–';
  const cards = [
    ['bell', 'gold', counts.pending || 0, 'New requests', 'pending'],
    ['calendar-check', 'info', upcoming, 'Upcoming jobs', 'accepted'],
    ['check-circle', 'success', counts.completed || 0, 'Jobs completed', 'completed'],
    ['star-solid', 'gold', rating, profile.review_count ? `Rating · ${profile.review_count} review${profile.review_count === 1 ? '' : 's'}` : 'No reviews yet', 'reviews']
  ];
  $('[data-stats]', root).innerHTML = cards.map(([ic, tone, n, label, go]) => `
    <button type="button" class="db-stat db-stat-${tone}" data-stat="${go}">
      <span class="db-stat-icon">${icon(ic)}</span>
      <span><b>${esc(String(n))}</b><small>${esc(label)}</small></span>
    </button>`).join('');
}

function paintBanner() {
  const { percent, missing } = profile.completeness;
  const box = $('[data-profile-banner]', root);
  if (percent === 100) { box.innerHTML = ''; return; }
  box.innerHTML = `
    <div class="db-banner">
      <div class="db-banner-ring" style="--p:${percent}"><b>${percent}%</b></div>
      <div class="db-banner-text">
        <b>Your profile is ${percent}% complete</b>
        <p>${missing.length} thing${missing.length === 1 ? '' : 's'} left, like: ${esc(missing.slice(0, 2).map(m => m.label.toLowerCase()).join(', '))}. A complete profile gets more bookings.</p>
      </div>
      <a class="btn btn-primary" href="/provider-setup.html">Complete my profile${icon('arrow-right')}</a>
    </div>`;
}

function paintFilters() {
  $('[data-filters]', root).innerHTML = FILTERS.map(s => {
    const label = s ? STATUS[s].short : 'All';
    const n = counts[s || 'all'] || 0;
    return `<button type="button" class="db-filter ${view.filter === s ? 'is-on' : ''}" data-filter="${s}" aria-pressed="${view.filter === s}">
      ${esc(label)}<span>${n}</span></button>`;
  }).join('');
}

// ---------- bookings ----------
function bookingCard(b) {
  const hint = whenHint(b.preferred_datetime);
  const phone = b.consumer.phone;
  const wa = whatsappLink(phone, `Assalam-o-Alaikum, this is ${me.full_name} from PakServe about booking #${b.booking_id}.`);
  const actions = {
    pending: `<button type="button" class="btn btn-primary" data-act="accept">${icon('check')}Accept</button>
              <button type="button" class="btn btn-ghost db-danger-text" data-act="cancel">Decline</button>`,
    accepted: `<button type="button" class="btn btn-primary" data-act="start">${icon('zap')}Start work</button>
               <button type="button" class="btn btn-outline" data-act="complete">${icon('check-circle')}Mark completed</button>
               <button type="button" class="btn btn-ghost db-danger-text" data-act="cancel">Cancel</button>`,
    in_progress: `<button type="button" class="btn btn-primary" data-act="complete">${icon('check-circle')}Mark completed</button>`
  }[b.status] || '';

  let foot = '';
  if (b.status === 'cancelled') {
    const by = b.cancelled_by === 'provider' ? 'you' : b.cancelled_by === 'consumer' ? 'the customer' : 'PakServe';
    foot = `<p class="db-note">${icon('info')}Cancelled by ${by}${b.cancel_reason ? `: “${esc(b.cancel_reason)}”` : '.'}</p>`;
  } else if (b.status === 'completed') {
    foot = b.review ? `<p class="db-note">Customer's rating: ${stars(b.review.rating)}</p>` : '<p class="db-note">No review yet.</p>';
  } else if (b.status === 'pending') {
    foot = `<p class="db-note">${icon('lock')}The customer's phone number shows after you accept.</p>`;
  }

  return `<article class="db-booking db-booking-${b.status}" data-booking="${b.booking_id}">
    <header class="db-booking-head">
      <span class="db-booking-id">#${b.booking_id}</span>
      ${statusBadge(b.status)}
      <span class="db-booking-age">Received ${esc(formatWhen(b.created_at, { time: false }))}</span>
    </header>
    <div class="db-booking-body">
      <div class="db-booking-main">
        <h3>${esc(b.listing.title)}</h3>
        <p class="db-booking-cat">${esc(b.listing.category)} · usual price ${esc(priceRange(b.listing))}</p>
        <dl class="db-facts">
          <div><dt>${icon('user')}Customer</dt><dd>${esc(b.consumer.name)}</dd></div>
          <div><dt>${icon('calendar')}When</dt><dd>${esc(formatWhen(b.preferred_datetime))}${hint ? ` <span class="db-when-hint">${hint}</span>` : ''}</dd></div>
          <div><dt>${icon('map-pin')}Address</dt><dd>${esc(b.service_address)}</dd></div>
          ${b.budget !== null ? `<div><dt>${icon('wallet')}Budget</dt><dd>${esc(rupees(b.budget))}</dd></div>` : ''}
          ${b.job_description ? `<div class="db-wide"><dt>${icon('message-circle')}Job details</dt><dd>${esc(b.job_description)}</dd></div>` : ''}
        </dl>
        ${phone ? `<div class="db-contact">
          <a class="btn btn-sm btn-outline" href="tel:${esc(phone)}">${icon('phone')}${esc(phone)}</a>
          ${wa ? `<a class="btn btn-sm db-wa" href="${esc(wa)}" target="_blank" rel="noopener">${icon('message-circle')}WhatsApp</a>` : ''}
        </div>` : ''}
        ${providerPayment(b)}
        ${foot}
      </div>
      ${actions ? `<div class="db-booking-actions">${actions}</div>` : ''}
    </div>
  </article>`;
}

async function paintList() {
  const list = $('[data-list]', root);
  const q = new URLSearchParams({ page: view.page, limit: 10 });
  if (view.filter) q.set('status', view.filter);
  const data = await api(`/api/provider/bookings?${q}`);
  if (!data.results.length) {
    const what = view.filter ? STATUS[view.filter].short.toLowerCase() + ' bookings' : 'bookings yet';
    list.innerHTML = emptyState('calendar', `No ${what}`,
      profile.status === 'approved'
        ? 'When a customer books you, the request shows here. Keep your profile complete to get more bookings.'
        : 'Customers can book you after your profile is approved.');
    return;
  }
  list.innerHTML = data.results.map(bookingCard).join('') + pager(data.page, data.pages);
}

async function act(id, action) {
  const words = {
    accept: ['Booking accepted. The customer has been told.'],
    start: ['Marked as started.'],
    complete: ['Job marked as completed. The customer can now leave a review.'],
    cancel: ['Booking cancelled. The customer has been told.']
  };
  let body;
  if (action === 'cancel') {
    const b = $(`[data-booking="${id}"]`, root);
    const declining = b.classList.contains('db-booking-pending');
    const reason = await askReason({
      title: declining ? `Decline booking #${id}?` : `Cancel booking #${id}?`,
      text: 'The customer will see your reason. Please be polite.',
      min: 10, confirm: declining ? 'Decline booking' : 'Cancel booking',
      placeholder: 'e.g. Sorry, I am not available on this day. Please book another time.'
    });
    if (reason === null) return;
    body = { reason };
  }
  if (action === 'complete') {
    const ok = await askConfirm({ title: `Is booking #${id} finished?`, text: 'Only mark it completed when the work is done. The customer can then leave a review.', confirm: 'Yes, it is completed' });
    if (!ok) return;
  }
  const card = $(`[data-booking="${id}"]`, root);
  $$('button', card).forEach(b => { b.disabled = true; });
  try {
    await api(`/api/provider/bookings/${id}/${action}`, { method: 'POST', body });
    toast(words[action][0]);
  } catch (err) {
    toast(err.message, 'danger');
  }
  await refresh();
}

// ---------- reviews ----------
function paintReviews() {
  $('[data-review-count]', root).textContent = reviews.length ? reviews.length : '';
  const box = $('[data-reviews]', root);
  if (!reviews.length) {
    box.innerHTML = emptyState('star', 'No reviews yet', 'After you complete a job, the customer can leave a review. It shows here and on your profile.');
    return;
  }
  box.innerHTML = reviews.map(r => `
    <article class="db-review ${r.is_hidden ? 'is-hidden' : ''}" data-review="${r.review_id}">
      <header>
        <span class="db-review-avatar">${esc(r.reviewer.charAt(0).toUpperCase())}</span>
        <div><b>${esc(r.reviewer)}</b><small>Booking #${r.booking_id} · ${esc(formatWhen(r.created_at, { time: false }))}</small></div>
        ${stars(r.rating)}
      </header>
      ${r.is_hidden ? '<p class="db-note">This review was hidden by PakServe and is not shown on your profile.</p>' : ''}
      ${r.comment ? `<p class="db-review-text">${esc(r.comment)}</p>` : '<p class="db-review-text db-muted">No comment, only stars.</p>'}
      ${r.provider_response
        ? `<div class="db-reply"><b>Your reply</b><p>${esc(r.provider_response)}</p></div>`
        : `<form class="db-reply-form" data-reply-form novalidate>
            <label class="visually-hidden" for="reply-${r.review_id}">Reply to ${esc(r.reviewer)}</label>
            <textarea class="textarea" id="reply-${r.review_id}" name="response" rows="2" maxlength="500" placeholder="Write a short, polite reply (you can reply once)"></textarea>
            <small class="field-error" data-err></small>
            <button type="submit" class="btn btn-sm btn-primary">${icon('message-circle')}Reply</button>
          </form>`}
    </article>`).join('');
}

// ---------- refresh / tabs ----------
async function refresh() {
  await loadAll();
  paintTop(); paintStats(); paintBanner(); paintFilters(); paintReviews();
  await paintList();
}
function showTab(tab) {
  view.tab = tab;
  $$('[data-tab]', root).forEach(t => {
    const on = t.dataset.tab === tab;
    t.classList.toggle('is-on', on);
    t.setAttribute('aria-selected', String(on));
  });
  $$('[data-panel]', root).forEach(p => { p.hidden = p.dataset.panel !== tab; });
  history.replaceState(null, '', `#${tab}`);
}

export async function render(el, user) {
  root = el; me = user;
  frame();
  if (location.hash === '#reviews') view.tab = 'reviews';
  await refresh();
  showTab(view.tab);

  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-tab]');
    if (t) { showTab(t.dataset.tab); return; }
    const st = e.target.closest('[data-stat]');
    if (st) {
      if (st.dataset.stat === 'reviews') { showTab('reviews'); return; }
      view.filter = st.dataset.stat; view.page = 1;
      showTab('bookings'); paintFilters(); await paintList();
      $('.db-tabs', root).scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const f = e.target.closest('[data-filter]');
    if (f) { view.filter = f.dataset.filter; view.page = 1; paintFilters(); await paintList(); return; }
    const pg = e.target.closest('[data-page]');
    if (pg) { view.page = Number(pg.dataset.page); await paintList(); $('.db-tabs', root).scrollIntoView({ behavior: 'smooth' }); return; }
    const a = e.target.closest('[data-act]');
    if (a) { act(Number(a.closest('[data-booking]').dataset.booking), a.dataset.act); return; }
    const pay = e.target.closest('[data-pay-ask], [data-pay-cash], [data-pay-withdraw]');
    if (pay) {
      const id = Number(pay.closest('[data-booking]').dataset.booking);
      try {
        const b = await api(`/api/provider/bookings/${id}`);
        if (pay.matches('[data-pay-ask]')) {
          const amount = await askAmount(b);
          if (amount === null) return;
          await api(`/api/provider/bookings/${id}/payment-request`, { method: 'POST', body: { amount } });
          toast(`Payment request for ${rupees(amount)} sent to ${b.consumer.name}.`);
        } else if (pay.matches('[data-pay-cash]')) {
          if (!await askConfirm({ title: `Cash ${rupees(b.payment.amount)} received?`, text: 'Only confirm when the money is in your hand. This cannot be undone.', confirm: 'Yes, received' })) return;
          await api(`/api/provider/bookings/${id}/payment-cash`, { method: 'POST' });
          toast('Cash payment recorded.');
        } else {
          if (!await askConfirm({ title: 'Withdraw the payment request?', text: 'The customer will no longer see the Pay button. You can ask again later.', confirm: 'Withdraw', tone: 'danger' })) return;
          await api(`/api/provider/bookings/${id}/payment-cancel`, { method: 'POST' });
          toast('Payment request withdrawn.');
        }
      } catch (er) { toast(er.message, 'danger'); }
      await paintList();
    }
  });

  root.addEventListener('submit', async e => {
    const form = e.target.closest('[data-reply-form]');
    if (!form) return;
    e.preventDefault();
    const id = form.closest('[data-review]').dataset.review;
    const text = form.response.value.trim();
    const err = $('[data-err]', form);
    if (text.length < 2) { err.innerHTML = `${icon('alert', 'icon-sm')}Write your reply first`; return; }
    const btn = $('button', form);
    btn.disabled = true;
    try {
      await api(`/api/provider/reviews/${id}/respond`, { method: 'POST', body: { response: text } });
      toast('Reply saved. It shows on your profile.');
      reviews = await api('/api/provider/reviews');
      paintReviews();
    } catch (er) {
      btn.disabled = false;
      err.innerHTML = `${icon('alert', 'icon-sm')}${esc(er.message)}`;
    }
  });

  window.addEventListener('hashchange', () => {
    const tab = location.hash.slice(1);
    if (['bookings', 'reviews'].includes(tab) && tab !== view.tab) showTab(tab);
  });

  // New requests show up by themselves (and keep the "online" dot fresh)
  whileVisible(async () => {
    if (document.querySelector('dialog[open]') || root.querySelector('[data-reply-form] textarea:focus')) return;
    try {
      const before = counts.pending;
      await loadCounts();
      paintStats(); paintFilters();
      if (counts.pending > before) {
        toast('You have a new booking request!', 'info');
        await paintList();
      }
    } catch { /* try again next minute */ }
  }, 60000);
}

// frontend/js/provider.js
// Provider profile page: /provider.html?id=37
// One call to /api/providers/:id gives the whole public profile (never email, phone or CNIC).
// Part 1: cover, identity, online / open now, tabs, booking panel, overview, share and report.
// Part 2: services and prices, photos (with a big viewer), reviews, and the booking form.

import { renderLayout } from './layout.js';
import { api, ApiError, getMe } from './api.js';
import { esc, icon, initials, rupees, categoryIcon, toast } from './ui.js';
import { stars, AVATAR_COLOURS } from './provider-card.js';

renderLayout();

const $ = (sel) => document.querySelector(sel);
const loadingBox = $('[data-profile-loading]');
const profileBox = $('[data-profile]');
const missingBox = $('[data-profile-missing]');
const id = Number.parseInt(new URLSearchParams(location.search).get('id'), 10);

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MODES = { home: 'Home visits', shop: 'At my shop', both: 'Home visits and at my shop' };

// ---------- small helpers ----------
const cleanName = (n) => n.replace(/\s*\(demo\)\s*/i, '').trim();
const isDemo = (n) => /\(demo\)/i.test(n);
const monthYear = (s) => new Date(String(s).replace(' ', 'T')).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

// "20:00" -> "8 pm", "09:30" -> "9:30 am"
function time12(t) {
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 || 12;
  return m ? `${hour}:${String(m).padStart(2, '0')} ${suffix}` : `${hour} ${suffix}`;
}

// Today's day number (1 = Monday) in Pakistan, whatever the visitor's own clock says
function pakistanDay() {
  const short = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short' }).format(new Date());
  return { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[short];
}

function lastSeen(minutes) {
  if (minutes === null || minutes === undefined) return '';
  if (minutes < 60) return `Active ${minutes} min ago`;
  if (minutes < 1440) { const h = Math.round(minutes / 60); return `Active ${h} ${h === 1 ? 'hour' : 'hours'} ago`; }
  const d = Math.round(minutes / 1440);
  return d <= 30 ? `Active ${d} ${d === 1 ? 'day' : 'days'} ago` : '';
}

function setMeta(name, value, attr = 'name') {
  let el = document.querySelector(`meta[${attr}="${name}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, name); document.head.append(el); }
  el.setAttribute('content', value);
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
}

// ---------- Part 1 ----------
function render(p, parentOf) {
  const name = cleanName(p.full_name);
  const primary = p.categories.find(c => c.is_primary) || p.categories[0];
  const parent = primary ? parentOf.get(primary.category_id) : null;
  const iconName = categoryIcon(parent?.name);
  const shopPhoto = p.portfolio.find(x => x.photo_type === 'shop');

  // Cover: their shop photo if they have one, otherwise a pattern in the category's colours
  const cover = $('[data-cover]');
  cover.dataset.icon = iconName;
  if (shopPhoto) {
    cover.classList.add('has-photo');
    cover.style.setProperty('--cover-img', `url("${shopPhoto.url}")`);
  } else {
    cover.insertAdjacentHTML('beforeend', `<span class="pv-cover-art" aria-hidden="true">${icon(iconName)}</span>`);
  }
  if (p.shop?.name) {
    const tag = $('[data-cover-tag]');
    tag.hidden = false;
    tag.querySelector('span').textContent = p.shop.area ? `${p.shop.name} · ${p.shop.area}` : p.shop.name;
  }

  // Photo with the green "online" dot
  const colour = AVATAR_COLOURS[p.provider_id % AVATAR_COLOURS.length];
  const dot = p.online ? '<span class="pv-online-dot" title="Online now"><span class="visually-hidden">Online now</span></span>' : '';
  $('[data-avatar]').innerHTML = (p.photo_url
    ? `<img class="pv-avatar" src="${esc(p.photo_url)}" alt="Photo of ${esc(name)}" width="140" height="140">`
    : `<span class="pv-avatar" style="--av:${colour}" aria-hidden="true">${esc(initials(name))}</span>`) + dot;

  // Badges: Approved, Demo, and Online / Open now
  $('[data-name]').textContent = name;
  $('[data-demo]').hidden = !isDemo(p.full_name);
  const status = $('[data-status]');
  if (p.online) {
    status.hidden = false;
    status.className = 'pv-status is-online';
    status.innerHTML = '<span class="pv-dot"></span>Online now';
  } else if (lastSeen(p.last_seen_minutes)) {
    status.hidden = false;
    status.className = 'pv-status';
    status.textContent = lastSeen(p.last_seen_minutes);
  }
  $('[data-service]').innerHTML = primary
    ? `<span class="pv-service-icon" data-icon="${iconName}">${icon(iconName)}</span>${esc(primary.name)}`
    : '';

  // Quick facts under the name
  const openText = p.open_now === true
    ? `<li class="pv-open is-open"><span class="pv-dot"></span><b>Open now</b>${p.closes_at ? ` · closes ${time12(p.closes_at)}` : ''}</li>`
    : p.open_now === false
      ? `<li class="pv-open is-closed"><span class="pv-dot"></span><b>Closed</b>${p.opens_next ? ` · opens ${p.opens_next.day_name} ${time12(p.opens_next.time)}` : ''}</li>`
      : '';
  const rating = p.review_count > 0
    ? `<li class="pv-rating"><span class="pro-stars" aria-hidden="true">${stars(p.avg_rating)}</span><b>${p.avg_rating.toFixed(1)}</b><span class="muted">(${p.review_count})</span><span class="visually-hidden">Rated ${p.avg_rating.toFixed(1)} out of 5 from ${p.review_count} reviews</span></li>`
    : `<li class="pv-rating"><span class="pro-new">${icon('sparkles')}New</span><span class="muted">No reviews yet</span></li>`;
  $('[data-quick]').innerHTML = openText + rating +
    `<li>${icon('award')}<b>${p.jobs_completed}</b>${p.jobs_completed === 1 ? 'job' : 'jobs'} done</li>` +
    `<li>${icon('briefcase')}<b>${p.experience_years}</b>${p.experience_years === 1 ? 'year' : 'years'} experience</li>` +
    `<li>${icon('map-pin')}${esc(p.service_areas.join(', ') || p.city)}</li>`;
  $('[data-review-count]').textContent = p.review_count ? `(${p.review_count})` : '';

  // Booking panel: a price RANGE, because the final price is agreed for each job
  const lows = p.listings.map(l => l.price_min);
  const highs = p.listings.map(l => l.price_max ?? l.price_min);
  const low = Math.min(...lows);
  const high = Math.max(...highs);
  $('[data-price]').innerHTML = `<small>Usual price</small><b>${esc(rupees(low))}${high > low ? ` – ${esc(rupees(high))}` : ''}</b>`;
  $('[data-negotiable]').hidden = !p.price_negotiable;
  if (p.visit_fee !== null) {
    const visit = $('[data-visit]');
    visit.hidden = false;
    visit.innerHTML = `${icon('home')}<span>${p.visit_fee === 0 ? '<b>Free visit</b> to check the job' : `<b>Visit charge ${esc(rupees(p.visit_fee))}</b> to come and check the job`}</span>`;
  }

  // Overview
  $('[data-about]').textContent = p.description || `${name} offers ${primary ? primary.name.toLowerCase() : 'services'} in ${p.city}.`;
  const skills = p.skills.length ? p.skills : p.categories.map(c => c.name);
  $('[data-skills]').innerHTML = skills.map(s => `<li>${icon('check')}${esc(s)}</li>`).join('');
  if (p.other_skills) {
    const other = $('[data-other-skills]');
    other.hidden = false;
    other.innerHTML = `<b>Also:</b> ${esc(p.other_skills)}`;
  }

  const details = [
    [icon('home'), 'Where I work', MODES[p.service_mode] || MODES.home],
    p.shop ? [icon('store'), 'Shop', p.shop.area ? `${esc(p.shop.name)}<small>${esc(p.shop.area)}</small>` : esc(p.shop.name), true] : null,
    [icon('map-pin'), 'Cities', esc(p.service_areas.join(', ') || p.city), true],
    p.languages.length ? [icon('languages'), 'Languages', esc(p.languages.join(', ')), true] : null,
    p.warranty_days ? [icon('shield-check'), 'Warranty', `${p.warranty_days} days on my work <small>As stated by the provider</small>`, true] : null,
    [icon('zap'), 'Emergency service', p.emergency_service ? 'Yes, same-day jobs possible' : 'No, booked jobs only'],
    [icon('calendar'), 'On PakServe since', monthYear(p.member_since)]
  ].filter(Boolean);
  $('[data-details]').innerHTML = details.map(([ic, label, value, isHtml]) =>
    `<div class="pv-detail"><dt>${ic}${label}</dt><dd>${isHtml ? value : esc(value)}</dd></div>`).join('');

  // Weekly timetable with today highlighted
  const table = $('[data-hours]');
  if (p.hours.length) {
    const today = pakistanDay();
    table.innerHTML = '<caption class="visually-hidden">Opening hours, Monday to Sunday</caption><tbody>' +
      [1, 2, 3, 4, 5, 6, 7].map((d) => {
        const h = p.hours.find(x => x.day === d);
        return `<tr class="${d === today ? 'is-today' : ''}${h ? '' : ' is-off'}">
          <th scope="row">${DAYS[d]}${d === today ? ' <span class="pv-today">Today</span>' : ''}</th>
          <td>${h ? `${time12(h.open)} – ${time12(h.close)}` : 'Closed'}</td></tr>`;
      }).join('') + '</tbody>';
  } else {
    table.hidden = true;
    $('[data-hours-none]').hidden = false;
    $('[data-hours-zone]').hidden = true;
  }

  // Breadcrumb
  const crumbCat = $('[data-crumb-category]');
  if (parent) { crumbCat.hidden = false; crumbCat.innerHTML = `<a href="/search.html?category=${parent.category_id}">${esc(parent.name)}</a>`; }
  $('[data-crumb-name]').textContent = name;

  // Share on WhatsApp (opens WhatsApp with a ready message) and copy link
  const pageUrl = `${location.origin}/provider.html?id=${p.provider_id}`;
  const service = primary ? primary.name.replace(/\s*\(.*\)$/, '') : 'Service provider';
  $('[data-share]').href = `https://wa.me/?text=${encodeURIComponent(`${name}, ${service} in ${p.city}, on PakServe: ${pageUrl}`)}`;
  $('[data-copy]').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(pageUrl); toast('Link copied', 'success'); }
    catch { toast('Could not copy. Please copy the address from the browser bar.', 'error'); }
  });

  // SEO: the provider's own title, description and canonical link
  const title = `${name}, ${service} in ${p.city} | PakServe`;
  const desc = `${name}: ${service.toLowerCase()} in ${p.service_areas.join(', ') || p.city}. ${p.experience_years} years experience, usual price ${rupees(low)}${high > low ? `–${rupees(high)}` : ''}. Approved on PakServe. Book online and pay after the job.`;
  document.title = title;
  setMeta('description', desc);
  setMeta('og:title', title, 'property');
  setMeta('og:description', desc, 'property');
  $('link[rel="canonical"]').href = pageUrl;

  loadingBox.hidden = true;
  missingBox.hidden = true;
  profileBox.hidden = false;
  setUpTabs();
  setUpReport(p, name);
  renderServices(p);
  renderPhotos(p, name);
  renderReviews(p);
  setUpBooking(p, name);
}

// ---------- Tabs: highlight the part of the page you are reading ----------
function setUpTabs() {
  const links = [...document.querySelectorAll('[data-tab]')];
  const sections = links.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  const mark = (id) => links.forEach(a => {
    const on = a.getAttribute('href') === `#${id}`;
    a.classList.toggle('is-active', on);
    if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
  });
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => {
    const visible = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (visible) mark(visible.target.id);
  }, { rootMargin: '-140px 0px -55% 0px' });
  sections.forEach(s => io.observe(s));
}

// ---------- Report this profile (login needed) ----------
const REASONS = [
  ['fake_profile', 'This profile is fake'],
  ['wrong_information', 'The information is wrong'],
  ['rude_or_unsafe', 'The provider was rude or unsafe'],
  ['spam', 'Spam or advertising'],
  ['other', 'Something else']
];

function setUpReport(p, name) {
  $('[data-report]').addEventListener('click', async () => {
    const me = await getMe().catch(() => null);
    if (!me) {
      location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.search)}`;
      return;
    }
    const dlg = document.createElement('dialog');
    dlg.className = 'pv-dialog';
    dlg.setAttribute('aria-labelledby', 'report-title');
    dlg.innerHTML = `
      <form method="dialog" class="pv-dialog-form" novalidate>
        <h2 id="report-title">${icon('flag')}Report ${esc(name)}</h2>
        <p>Tell us what is wrong. Our team will check this profile. The provider will not see who reported it.</p>
        <fieldset><legend>Reason</legend>
          ${REASONS.map(([v, l], i) => `<label class="pv-radio"><input type="radio" name="reason" value="${v}" ${i === 0 ? 'required' : ''}><span>${l}</span></label>`).join('')}
        </fieldset>
        <label class="pv-field"><span>More details (optional)</span><textarea name="details" maxlength="500" rows="3"></textarea></label>
        <p class="pv-dialog-error" role="alert" hidden></p>
        <div class="pv-dialog-actions">
          <button type="button" class="btn btn-ghost" value="cancel" data-cancel>Cancel</button>
          <button type="submit" class="btn btn-primary" data-send>Send report</button>
        </div>
      </form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form');
    const error = dlg.querySelector('.pv-dialog-error');
    dlg.querySelector('[data-cancel]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => dlg.remove());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const reason = form.reason.value;
      if (!reason) { error.hidden = false; error.textContent = 'Please choose a reason.'; return; }
      const send = dlg.querySelector('[data-send]');
      send.disabled = true;
      try {
        await api(`/api/providers/${p.provider_id}/report`, { method: 'POST', body: { reason, details: form.details.value.trim() || null } });
        dlg.close();
        toast('Thank you. Our team will look into this profile.', 'success');
      } catch (err) {
        error.hidden = false;
        error.textContent = err instanceof ApiError ? err.message : 'Could not send. Please try again.';
        send.disabled = false;
      }
    });
    dlg.showModal();
  });
}


// =====================================================================
// Part 2
// =====================================================================
const priceText = (l) => l.price_max && l.price_max > l.price_min
  ? `${rupees(l.price_min)} – ${rupees(l.price_max)}` : rupees(l.price_min);

// ---------- Services and prices ----------
function renderServices(p) {
  $('[data-services-note]').textContent = p.price_negotiable
    ? 'Usual prices. The final price depends on your job and is agreed with the provider.'
    : 'Usual prices for each service.';
  $('[data-services]').innerHTML = p.listings.map(l => `
    <li class="pv-service-row">
      <div class="pv-service-main">
        <h3>${esc(l.title)}</h3>
        <p class="pv-service-meta"><span class="pv-chip">${esc(l.category_name)}</span>${l.duration_estimate ? `<span>${icon('clock')}${esc(l.duration_estimate)}</span>` : ''}</p>
        ${l.description ? `<p class="pv-service-desc">${esc(l.description)}</p>` : ''}
      </div>
      <div class="pv-service-side">
        <p class="pv-service-price"><b>${esc(priceText(l))}</b>${p.price_negotiable ? '<small>negotiable</small>' : ''}</p>
        <button type="button" class="btn btn-outline btn-sm" data-book-listing="${l.listing_id}">Book this</button>
      </div>
    </li>`).join('');
}

// ---------- Photos with filter and big viewer ----------
function renderPhotos(p, name) {
  const all = p.portfolio;
  const gallery = $('[data-gallery]');
  const filterBox = $('[data-photo-filter]');
  $('[data-photos-empty]').hidden = all.length > 0;
  if (!all.length) { gallery.hidden = true; return; }

  let shown = all;
  const draw = () => {
    gallery.innerHTML = shown.map((ph, i) => `
      <li><button type="button" class="pv-thumb" data-photo="${i}" aria-label="Open photo ${i + 1} of ${shown.length}${ph.caption ? `: ${esc(ph.caption)}` : ''}">
        <img src="${esc(ph.url)}" alt="" loading="lazy" width="320" height="240">
        ${ph.photo_type === 'shop' ? `<span class="pv-thumb-tag">${icon('store')}Shop</span>` : ''}
        ${ph.caption ? `<span class="pv-thumb-cap">${esc(ph.caption)}</span>` : ''}
      </button></li>`).join('');
  };
  const shops = all.filter(x => x.photo_type === 'shop').length;
  if (shops && shops < all.length) {
    filterBox.hidden = false;
    filterBox.innerHTML = [['all', `All (${all.length})`], ['shop', `Shop (${shops})`], ['work', `Work (${all.length - shops})`]]
      .map(([k, l], i) => `<button type="button" data-filter="${k}" aria-pressed="${i === 0}">${l}</button>`).join('');
    filterBox.addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      filterBox.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      shown = b.dataset.filter === 'all' ? all : all.filter(x => x.photo_type === b.dataset.filter);
      draw();
    });
  }
  draw();

  // Big viewer: click a photo; arrows or swipe-free buttons move; Esc closes
  const lb = $('[data-lightbox]');
  let at = 0;
  const showAt = (i) => {
    at = (i + shown.length) % shown.length;
    const ph = shown[at];
    $('[data-lb-img]').src = ph.url;
    $('[data-lb-img]').alt = ph.caption || `Photo ${at + 1} of ${name}'s ${ph.photo_type === 'shop' ? 'shop' : 'work'}`;
    $('[data-lb-caption]').textContent = `${ph.caption ? `${ph.caption} · ` : ''}${at + 1} of ${shown.length}`;
    lb.querySelectorAll('.pv-lb-nav').forEach(b => { b.hidden = shown.length < 2; });
  };
  gallery.addEventListener('click', (e) => {
    const b = e.target.closest('[data-photo]');
    if (!b) return;
    showAt(Number(b.dataset.photo));
    lb.showModal();
  });
  $('[data-lb-prev]').addEventListener('click', () => showAt(at - 1));
  $('[data-lb-next]').addEventListener('click', () => showAt(at + 1));
  $('[data-lb-close]').addEventListener('click', () => lb.close());
  lb.addEventListener('click', (e) => { if (e.target === lb) lb.close(); });   // click outside the photo
  lb.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') showAt(at - 1);
    if (e.key === 'ArrowRight') showAt(at + 1);
  });
}

// ---------- Reviews ----------
function renderReviews(p) {
  const list = p.reviews;
  $('[data-reviews-empty]').hidden = list.length > 0;
  if (!list.length) return;
  const counts = [5, 4, 3, 2, 1].map(n => list.filter(r => r.rating === n).length);
  const summary = $('[data-review-summary]');
  summary.hidden = false;
  summary.innerHTML = `
    <div class="pv-rs-score"><b>${p.avg_rating.toFixed(1)}</b><span class="pro-stars" aria-hidden="true">${stars(p.avg_rating)}</span>
      <small>${p.review_count} ${p.review_count === 1 ? 'review' : 'reviews'}</small></div>
    <ul class="pv-rs-bars" aria-label="Ratings breakdown">
      ${[5, 4, 3, 2, 1].map((n, i) => `<li><span>${n} ${icon('star-solid')}</span>
        <span class="pv-rs-bar"><span style="width:${list.length ? Math.round((counts[i] / list.length) * 100) : 0}%"></span></span>
        <span class="pv-rs-n">${counts[i]}</span></li>`).join('')}
    </ul>`;
  const date = (d) => new Date(String(d).replace(' ', 'T')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  $('[data-reviews]').innerHTML = list.map(r => `
    <li class="pv-review">
      <div class="pv-review-head">
        <span class="pv-review-avatar" aria-hidden="true">${esc((r.reviewer || '?').charAt(0).toUpperCase())}</span>
        <div><b>${esc(r.reviewer || 'Customer')}</b><small>${date(r.created_at)} · Completed booking</small></div>
        <span class="pro-stars pv-review-stars" aria-label="${r.rating} out of 5">${stars(r.rating)}</span>
      </div>
      ${r.comment ? `<p class="pv-review-text">${esc(r.comment)}</p>` : ''}
      ${r.provider_response ? `<div class="pv-review-reply"><b>Reply from the provider</b><p>${esc(r.provider_response)}</p></div>` : ''}
    </li>`).join('');
}

// ---------- Booking ----------
function pad(n) { return String(n).padStart(2, '0'); }
function ymd(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function minutes(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }

// Times a customer can choose on a date: every 30 minutes inside the provider's hours,
// and at least 30 minutes from now (the server checks this too).
function slotsFor(dateStr, hours) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = ((new Date(y, m - 1, d).getDay() + 6) % 7) + 1;   // 1 = Monday ... 7 = Sunday
  const h = hours.find(x => x.day === day);
  if (!h) return { day, closed: true, slots: [] };
  const now = new Date();
  const earliest = ymd(now) === dateStr ? now.getHours() * 60 + now.getMinutes() + 30 : -1;
  const slots = [];
  for (let t = minutes(h.open); t <= minutes(h.close) - 30; t += 30) {
    if (t >= earliest) slots.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
  }
  return { day, closed: false, slots };
}

function setUpBooking(p, name) {
  const dlg = $('#book');
  const body = $('[data-book-body]');
  $('[data-book-name]').textContent = name;
  const close = () => dlg.close();
  $('[data-book-close]').addEventListener('click', close);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });

  async function open(listingId) {
    const me = await getMe().catch(() => null);
    const next = encodeURIComponent(`${location.pathname}${location.search}#book`);
    if (!me) {
      body.innerHTML = `
        <p class="pv-book-msg">${icon('user')}<span>Please <b>log in as a customer</b> to send a booking request. It is free.</span></p>
        <div class="pv-dialog-actions">
          <a class="btn btn-outline" href="/register.html?role=consumer&next=${next}">Create account</a>
          <a class="btn btn-primary" href="/login.html?next=${next}">${icon('login')}Log in</a>
        </div>`;
    } else if (me.role !== 'consumer') {
      body.innerHTML = `<p class="pv-book-msg">${icon('info')}<span>Only <b>customer accounts</b> can book. You are logged in as a ${esc(me.role)}.</span></p>
        <div class="pv-dialog-actions"><button type="button" class="btn btn-primary" data-book-ok>OK</button></div>`;
      body.querySelector('[data-book-ok]').addEventListener('click', close);
    } else {
      drawForm(listingId);
    }
    dlg.showModal();
  }

  function drawForm(listingId) {
    const today = new Date();
    const max = new Date(Date.now() + 89 * 86400000);
    const fixedHours = p.hours.length > 0;
    body.innerHTML = `
      <form class="pv-book-form" novalidate>
        <label class="pv-field"><span>Service</span>
          <select name="listing_id" required>${p.listings.map(l => `<option value="${l.listing_id}" ${l.listing_id === listingId ? 'selected' : ''}>${esc(l.title)} · ${esc(priceText(l))}</option>`).join('')}</select>
          <small class="pv-field-error" data-err="listing_id"></small></label>
        <div class="pv-field-row">
          <label class="pv-field"><span>Date</span>
            <input type="date" name="date" required min="${ymd(today)}" max="${ymd(max)}">
          </label>
          <label class="pv-field"><span>Time ${fixedHours ? '<small>(Pakistan time)</small>' : ''}</span>
            ${fixedHours ? '<select name="time" required disabled><option value="">Choose a date first</option></select>' : '<input type="time" name="time" required step="1800">'}
          </label>
        </div>
        <small class="pv-field-error" data-err="preferred_datetime"></small>
        <label class="pv-field"><span>Address where the work is needed</span>
          <textarea name="service_address" rows="2" required minlength="10" maxlength="255" placeholder="House number, street, area, city"></textarea>
          <small class="pv-field-hint">The provider sees your address only after you send the request.</small>
          <small class="pv-field-error" data-err="service_address"></small></label>
        <label class="pv-field"><span>What do you need done? <small>(optional)</small></span>
          <textarea name="job_description" rows="3" maxlength="1000" placeholder="For example: 2 ceiling fans to fit, one switch board is not working"></textarea>
          <small class="pv-field-error" data-err="job_description"></small></label>
        <label class="pv-field"><span>Your budget in rupees <small>(optional)</small></span>
          <input type="number" name="budget" min="0" max="10000000" step="100" inputmode="numeric" placeholder="e.g. 2500">
          <small class="pv-field-hint">${p.price_negotiable ? 'The price is negotiable. Your budget helps the provider reply with a fair price.' : 'Helps the provider understand your job.'}${p.visit_fee ? ` Visit charge: ${esc(rupees(p.visit_fee))}.` : ''}</small>
          <small class="pv-field-error" data-err="budget"></small></label>
        <p class="pv-dialog-error" role="alert" hidden></p>
        <div class="pv-dialog-actions">
          <button type="button" class="btn btn-ghost" data-book-cancel>Cancel</button>
          <button type="submit" class="btn btn-primary" data-book-send>${icon('calendar-check')}Send booking request</button>
        </div>
        <p class="pv-book-small">No payment now. You pay the provider directly after the job. Their phone number is shared after they accept.</p>
      </form>`;
    const form = body.querySelector('form');
    const dateBox = form.elements.date;
    const timeBox = form.elements.time;
    body.querySelector('[data-book-cancel]').addEventListener('click', close);

    if (fixedHours) {
      dateBox.addEventListener('change', () => {
        if (!dateBox.value) return;
        const { day, closed, slots } = slotsFor(dateBox.value, p.hours);
        timeBox.disabled = closed || !slots.length;
        timeBox.innerHTML = closed
          ? `<option value="">Closed on ${DAYS[day]}s</option>`
          : !slots.length ? '<option value="">No times left today</option>'
          : '<option value="">Choose a time</option>' + slots.map(t => `<option value="${t}">${time12(t)}</option>`).join('');
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      form.querySelectorAll('.pv-field-error').forEach(x => { x.textContent = ''; });
      const err = form.querySelector('.pv-dialog-error');
      err.hidden = true;
      const show = (field, msg) => { const el = form.querySelector(`[data-err="${field}"]`); if (el) el.textContent = msg; };
      if (!dateBox.value || !timeBox.value) { show('preferred_datetime', 'Choose a date and a time.'); return; }
      if (form.service_address.value.trim().length < 10) { show('service_address', 'Please write the full address (at least 10 characters).'); return; }

      const payload = {
        listing_id: Number(form.listing_id.value),
        preferred_datetime: `${dateBox.value}T${timeBox.value}`,
        service_address: form.service_address.value.trim(),
        job_description: form.job_description.value.trim() || null,
        budget: form.budget.value === '' ? null : Number(form.budget.value)
      };
      const send = form.querySelector('[data-book-send]');
      send.disabled = true;
      try {
        const booking = await api('/api/bookings', { method: 'POST', body: payload });
        body.innerHTML = `
          <div class="pv-book-done">
            <span class="pv-book-done-icon">${icon('check-circle')}</span>
            <h3>Request sent</h3>
            <p>Booking <b>#${booking.booking_id}</b> is waiting for ${esc(name)} to accept. You will get a notification when they reply.
            Their phone number appears in your booking once they accept.</p>
            <div class="pv-dialog-actions">
              <button type="button" class="btn btn-ghost" data-book-ok>Close</button>
              <a class="btn btn-primary" href="/dashboard.html#bookings">View my bookings</a>
            </div>
          </div>`;
        body.querySelector('[data-book-ok]').addEventListener('click', close);
      } catch (ex) {
        send.disabled = false;
        if (ex instanceof ApiError && Object.keys(ex.details).length) {
          for (const [field, msg] of Object.entries(ex.details)) show(field, msg);
        } else {
          err.hidden = false;
          err.textContent = ex instanceof ApiError ? ex.message : 'Could not send. Please try again.';
        }
      }
    });
  }

  // Every "Book now" / "Book this" button opens the booking window
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-book-btn], [data-book-listing]');
    if (!btn) return;
    e.preventDefault();
    open(btn.dataset.bookListing ? Number(btn.dataset.bookListing) : p.listings[0]?.listing_id);
  });
  // Coming back from the login page with #book opens it straight away
  if (location.hash === '#book') open(p.listings[0]?.listing_id);
}

// ---------- Start ----------
async function start() {
  if (!Number.isInteger(id) || id < 1) return showMissing('notfound');
  try {
    const [p, parents] = await Promise.all([
      api(`/api/providers/${id}`),
      api('/api/categories').catch(() => [])    // only for icons, colours and the breadcrumb
    ]);
    const parentOf = new Map();   // service id -> main category
    parents.forEach(parent => parent.subcategories.forEach(s => parentOf.set(s.category_id, parent)));
    render(p, parentOf);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) return showMissing('notfound');
    showMissing('network');
  }
}
start();

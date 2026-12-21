// frontend/js/setup.js
// Provider profile setup: 6 steps with a "how complete" meter.
//   1 Photo and about   2 Services and skills   3 Where you work
//   4 Working hours     5 Prices                6 Languages and work photos
// Each step saves on its own, so the provider can stop and come back.

import { api, ApiError, getMe } from './api.js';
import { renderLayout } from './layout.js';
import { esc, icon, toast, categoryIcon, categoryUrdu, sortCategories } from './ui.js';
import { setError, clearErrors, clearOnInput, showServerErrors, alertBox, busy } from './auth-ui.js';
import { uploadImage } from './image-upload.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const STEPS = [
  { n: 1, title: 'Photo and about', keys: ['photo', 'about'] },
  { n: 2, title: 'Services and skills', keys: ['services', 'skills'] },
  { n: 3, title: 'Where you work', keys: ['areas', 'shop_photos'] },
  { n: 4, title: 'Working hours', keys: ['hours'] },
  { n: 5, title: 'Prices', keys: ['prices'] },
  { n: 6, title: 'Languages and work photos', keys: ['languages', 'work_photos'] }
];
const MAX_SERVICES = 10;
const MAX_SHOP_PHOTOS = 3;

const state = { me: null, profile: null, categories: [], skills: [], cities: [], step: 1 };

// ---------- loading and the side meter ----------
async function refresh() {
  state.profile = await api('/api/provider/profile');
  renderSide();
  renderStatus();
}

function stepDone(step) {
  const missing = new Set(state.profile.completeness.missing.map(m => m.key));
  return step.keys.every(k => !missing.has(k));
}

function renderSide() {
  const { percent, missing } = state.profile.completeness;
  const ring = $('[data-ring]');
  const length = 2 * Math.PI * 52;
  ring.style.strokeDasharray = `${length}`;
  ring.style.strokeDashoffset = `${length * (1 - percent / 100)}`;
  $('[data-meter]').classList.toggle('is-full', percent === 100);
  $('[data-percent]').textContent = `${percent}%`;
  $('[data-meter-note]').textContent = percent === 100
    ? 'Your profile is complete. Well done!'
    : `${missing.length} thing${missing.length === 1 ? '' : 's'} left. Next: ${missing[0].label.toLowerCase()}.`;

  $('[data-steps]').innerHTML = STEPS.map(s => {
    const done = stepDone(s);
    const cls = [s.n === state.step ? 'is-current' : '', done ? 'is-done' : ''].join(' ');
    return `<li class="${cls}"><button type="button" data-go="${s.n}" ${s.n === state.step ? 'aria-current="step"' : ''}>
      <span class="su-dot">${done ? icon('check') : s.n}</span><span>${esc(s.title)}</span></button></li>`;
  }).join('');

  $('[data-mobile-step]').textContent = state.step > STEPS.length ? 'All steps done' : `Step ${state.step} of ${STEPS.length}: ${STEPS[state.step - 1].title}`;
  $('[data-mobile-percent]').textContent = `${percent}% complete`;
  $('[data-mobile-fill]').style.width = `${percent}%`;
}

function renderStatus() {
  const p = state.profile;
  const box = $('[data-status]');
  const preview = $('[data-preview]');
  preview.href = `/provider.html?id=${p.provider_id}`;
  preview.hidden = p.status !== 'approved';
  const views = {
    approved: ['success', 'badge-check', 'Approved', 'Customers can find and book you.'],
    pending: ['warning', 'clock', 'Waiting for approval', 'Our team checks every new profile. A complete profile is easier to approve.'],
    rejected: ['danger', 'alert', 'Changes needed', p.rejection_reason ? `Our team says: ${p.rejection_reason}` : 'Please update your profile.'],
    suspended: ['danger', 'alert', 'Profile paused', 'Customers cannot book you right now. Please contact PakServe support.']
  };
  const [tone, ic, title, text] = views[p.status] || views.pending;
  box.className = `su-status su-status-${tone}`;
  box.innerHTML = `<span class="su-status-icon">${icon(ic)}</span>
    <div><b>${esc(title)}</b><p>${esc(text)}</p>
    ${p.status === 'rejected' ? '<button type="button" class="btn btn-sm btn-primary" data-resubmit>I fixed it, check again</button>' : ''}</div>`;
  const re = $('[data-resubmit]', box);
  if (re) re.addEventListener('click', async () => {
    re.disabled = true;
    try {
      await api('/api/provider/profile/resubmit', { method: 'POST' });
      toast('Sent. Our team will check your profile again.');
      await refresh();
    } catch (err) { re.disabled = false; toast(err.message, 'danger'); }
  });
}

// ---------- moving between steps ----------
function go(n, { scroll = true } = {}) {
  state.step = Math.min(Math.max(1, Number(n) || 1), STEPS.length + 1);   // 7 = done screen
  $$('[data-step]').forEach(el => { el.hidden = Number(el.dataset.step) !== state.step; });
  const hash = state.step > STEPS.length ? '#done' : `#step-${state.step}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
  FILL[state.step]?.();
  renderSide();
  if (scroll) {
    const top = $('.su-body').getBoundingClientRect().top + window.scrollY - 80;
    if (window.scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
    $(`[data-step="${state.step}"] h2`)?.focus({ preventScroll: true });
  }
}

// Every step form: an alert box at the top, Back button, errors clear on typing
function stepForm(n) {
  const form = $(`[data-step="${n}"]`);
  if (!$('[data-alert]', form)) form.querySelector('.su-card-head').insertAdjacentHTML('afterend', '<div class="auth-alert" data-alert hidden></div>');
  $('h2', form).setAttribute('tabindex', '-1');
  return form;
}
async function saveStep(form, work) {
  const btn = $('[data-save]', form);
  const alert = $('[data-alert]', form);
  clearErrors(form);
  alertBox(alert, null, '');
  busy(btn, true, 'Saving…');
  try {
    const goNext = await work();
    await refresh();
    if (goNext !== false) {
      toast('Saved.');
      go(state.step + 1);
    }
  } catch (err) {
    if (err instanceof ApiError && err.code === 'VALIDATION_ERROR' && showServerErrors(form, err.details)) return;
    alertBox(alert, 'danger', esc(err.message || 'Could not save. Please try again.'));
  } finally {
    busy(btn, false);
  }
}
function localErrors(form, errors) {
  if (!Object.keys(errors).length) return false;
  showServerErrors(form, errors);
  const first = form.querySelector('.has-error');
  if (first && !first.querySelector('[aria-invalid="true"]')) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return true;
}

// =====================================================================
// Step 1: photo and about
// =====================================================================
function paintPhoto() {
  const url = state.profile.photo_url;
  $('[data-photo-preview]').innerHTML = url
    ? `<img src="${esc(url)}" alt="Your profile photo">`
    : icon('user');
  $('[data-photo-preview]').classList.toggle('has-photo', Boolean(url));
  $('[data-photo-btn-text]').textContent = url ? 'Change photo' : 'Upload photo';
  $('[data-photo-remove]').hidden = !url;
}

function setUpStep1() {
  const form = stepForm(1);
  clearOnInput(form);
  const about = form.elements.description;
  const hint = () => {
    const n = about.value.trim().length;
    $('[data-about-count]').textContent = about.value.length;
    $('[data-about-hint]').innerHTML = n >= 30
      ? `${icon('check', 'icon-sm')} Good`
      : `Write at least 30 characters (${30 - n} more)`;
    $('[data-about-hint]').classList.toggle('ok', n >= 30);
  };
  about.addEventListener('input', hint);

  const input = $('[data-photo-input]');
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    setError(form, 'image', '');
    const label = input.closest('label');
    label.classList.add('is-busy');
    $('[data-photo-btn-text]').textContent = 'Uploading…';
    try {
      await uploadImage('/api/provider/photo', file);
      await refresh();
      toast('Photo saved.');
    } catch (err) {
      setError(form, 'image', (err.details && err.details.image) || err.message);
    } finally {
      label.classList.remove('is-busy');
      paintPhoto();
    }
  });
  $('[data-photo-remove]').addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    try {
      await api('/api/provider/photo', { method: 'DELETE' });
      await refresh();
      toast('Photo removed.');
    } catch (err) { toast(err.message, 'danger'); }
    e.currentTarget.disabled = false;
    paintPhoto();
  });

  form.addEventListener('submit', e => {
    e.preventDefault();
    const exp = form.elements.experience_years.value.trim();
    const errors = {};
    if (exp === '') errors.experience_years = 'How many years have you done this work?';
    else if (!/^\d+$/.test(exp) || Number(exp) > 60) errors.experience_years = 'Enter a whole number from 0 to 60';
    if (localErrors(form, errors)) return;
    saveStep(form, () => api('/api/provider/profile', {
      method: 'PATCH', body: { experience_years: Number(exp), description: about.value.trim() }
    }));
  });

  return () => {                       // fill the form from the saved profile
    form.elements.experience_years.value = state.profile.experience_years ?? '';
    about.value = state.profile.description || '';
    hint();
    paintPhoto();
  };
}

// =====================================================================
// Step 2: services and skills
// =====================================================================
const s2 = { chosen: new Map(), primary: null, main: null, skills: new Set() };

function parentOf(subId) {
  return state.categories.find(c => c.subcategories.some(s => s.category_id === subId));
}

function paintMains() {
  $('[data-mains]').innerHTML = state.categories.map(c => {
    const count = c.subcategories.filter(s => s2.chosen.has(s.category_id)).length;
    const on = c.category_id === s2.main;
    return `<button type="button" class="su-main-tab ${on ? 'is-on' : ''}" role="tab" aria-selected="${on}" data-main="${c.category_id}" data-icon="${categoryIcon(c.name)}">
      <span class="su-main-icon">${icon(categoryIcon(c.name))}</span>
      <span class="su-main-name">${esc(c.name)}<small lang="ur" dir="rtl">${esc(categoryUrdu(c.name))}</small></span>
      ${count ? `<span class="su-main-count">${count}</span>` : ''}
    </button>`;
  }).join('');
}

function paintSubs() {
  const main = state.categories.find(c => c.category_id === s2.main);
  $('[data-subs]').innerHTML = main ? main.subcategories.map(s => `
    <label class="su-sub">
      <input type="checkbox" value="${s.category_id}" ${s2.chosen.has(s.category_id) ? 'checked' : ''}>
      <span class="su-tick">${icon('check')}</span><span>${esc(s.name)}</span>
    </label>`).join('') : '';
}

function paintChosen() {
  const list = [...s2.chosen.values()];
  $('[data-chosen-box]').hidden = !list.length;
  $('[data-chosen]').innerHTML = list.map(c => {
    const main = c.category_id === s2.primary;
    return `<li class="${main ? 'is-primary' : ''}">
      <button type="button" class="su-star" data-star="${c.category_id}" aria-pressed="${main}" aria-label="${main ? 'Main service' : `Make ${esc(c.name)} my main service`}">${icon(main ? 'star-solid' : 'star')}</button>
      <span>${esc(c.name)}${main ? '<small>Main service</small>' : ''}</span>
      <button type="button" class="su-x" data-unchoose="${c.category_id}" aria-label="Remove ${esc(c.name)}">${icon('close')}</button>
    </li>`;
  }).join('');
}

function paintSkills() {
  const parents = [...new Set([...s2.chosen.values()].map(c => c.parent_id))];
  const groups = state.skills.filter(g => parents.includes(g.category_id));
  $('[data-skills]').innerHTML = groups.length ? groups.map(g => `
    <div class="su-skill-group">
      <b>${esc(g.name)}</b>
      <div class="su-skill-list">${g.skills.map(sk => `
        <label class="su-skill"><input type="checkbox" value="${sk.skill_id}" ${s2.skills.has(sk.skill_id) ? 'checked' : ''}>
          <span>${icon('check')}${esc(sk.name)}</span></label>`).join('')}
      </div>
    </div>`).join('') : '<p class="su-muted">Choose a service first, then your skills show here.</p>';
}

function paintStep2() { paintMains(); paintSubs(); paintChosen(); paintSkills(); }

function setUpStep2() {
  const form = stepForm(2);
  clearOnInput(form);

  $('[data-mains]').addEventListener('click', e => {
    const b = e.target.closest('[data-main]');
    if (!b) return;
    s2.main = Number(b.dataset.main);
    paintMains(); paintSubs();
  });
  $('[data-subs]').addEventListener('change', e => {
    const id = Number(e.target.value);
    setError(form, 'category_ids', '');
    if (e.target.checked) {
      if (s2.chosen.size >= MAX_SERVICES) {
        e.target.checked = false;
        setError(form, 'category_ids', `You can choose up to ${MAX_SERVICES} services`);
        return;
      }
      const parent = parentOf(id);
      const sub = parent.subcategories.find(s => s.category_id === id);
      s2.chosen.set(id, { category_id: id, name: sub.name, parent_id: parent.category_id });
      if (!s2.primary) s2.primary = id;
    } else {
      s2.chosen.delete(id);
      if (s2.primary === id) s2.primary = s2.chosen.keys().next().value || null;
    }
    paintMains(); paintChosen(); paintSkills();
  });
  $('[data-chosen]').addEventListener('click', e => {
    const star = e.target.closest('[data-star]');
    const x = e.target.closest('[data-unchoose]');
    if (star) { s2.primary = Number(star.dataset.star); paintChosen(); }
    if (x) {
      const id = Number(x.dataset.unchoose);
      s2.chosen.delete(id);
      if (s2.primary === id) s2.primary = s2.chosen.keys().next().value || null;
      paintStep2();
    }
  });
  $('[data-skills]').addEventListener('change', e => {
    const id = Number(e.target.value);
    if (e.target.checked) s2.skills.add(id); else s2.skills.delete(id);
  });
  $('[data-back]', form).addEventListener('click', () => go(1));

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!s2.chosen.size) {
      localErrors(form, { category_ids: 'Tick at least one service you do' });
      return;
    }
    // Only skills of the fields still chosen are sent
    const parents = new Set([...s2.chosen.values()].map(c => c.parent_id));
    const allowed = new Set(state.skills.filter(g => parents.has(g.category_id)).flatMap(g => g.skills.map(s => s.skill_id)));
    const skillIds = [...s2.skills].filter(id => allowed.has(id));
    saveStep(form, async () => {
      await api('/api/provider/categories', { method: 'PUT', body: { category_ids: [...s2.chosen.keys()], primary_id: s2.primary } });
      await api('/api/provider/skills', { method: 'PUT', body: { skill_ids: skillIds } });
      await api('/api/provider/profile', { method: 'PATCH', body: { other_skills: form.elements.other_skills.value.trim() } });
    });
  });

  return () => {
    const p = state.profile;
    s2.chosen = new Map();
    for (const c of p.categories) {
      const parent = parentOf(c.category_id);
      if (parent) s2.chosen.set(c.category_id, { category_id: c.category_id, name: c.name, parent_id: parent.category_id });
    }
    s2.primary = (p.categories.find(c => c.is_primary) || p.categories[0] || {}).category_id || null;
    s2.main = s2.primary ? parentOf(s2.primary)?.category_id : state.categories[0]?.category_id;
    s2.skills = new Set(p.skills.map(s => s.skill_id));
    form.elements.other_skills.value = p.other_skills || '';
    paintStep2();
  };
}

// =====================================================================
// Step 3: where you work
// =====================================================================
function paintShopPhotos() {
  const photos = state.profile.portfolio.filter(x => x.photo_type === 'shop');
  const tiles = photos.map(ph => `
    <li class="su-photo-tile"><img src="${esc(ph.url)}" alt="${esc(ph.caption || 'Shop photo')}" loading="lazy">
      <button type="button" class="su-photo-del" data-del-photo="${ph.image_id}" aria-label="Delete this photo">${icon('close')}</button></li>`);
  if (photos.length < MAX_SHOP_PHOTOS) {
    tiles.push(`<li><label class="su-photo-add">${icon('image')}<span>Add photo</span><small>${photos.length} of ${MAX_SHOP_PHOTOS}</small>
      <input type="file" accept="image/jpeg,image/png,image/webp" data-add-shop-photo></label></li>`);
  }
  $('[data-shop-photos]').innerHTML = tiles.join('');
}

function setUpStep3() {
  const form = stepForm(3);
  clearOnInput(form);
  const shopBox = $('[data-shop]');
  const showShop = () => { shopBox.hidden = form.elements.has_shop.value !== 'yes'; };
  form.addEventListener('change', e => { if (e.target.name === 'has_shop') showShop(); });

  $('[data-shop-photos]').addEventListener('change', async e => {
    if (!e.target.matches('[data-add-shop-photo]')) return;
    const file = e.target.files[0];
    if (!file) return;
    const tile = e.target.closest('label');
    tile.classList.add('is-busy');
    tile.querySelector('span').textContent = 'Uploading…';
    setError(form, 'shop_photos', '');
    try {
      // The server allows shop photos only when "I have a shop" is saved
      if (!state.profile.has_shop) await api('/api/provider/profile', { method: 'PATCH', body: { has_shop: true } });
      await uploadImage('/api/provider/portfolio', file, { photo_type: 'shop' });
      await refresh();
      toast('Shop photo saved.');
    } catch (err) {
      setError(form, 'shop_photos', (err.details && (err.details.image || err.details.photo_type)) || err.message);
    }
    paintShopPhotos();
  });
  $('[data-shop-photos]').addEventListener('click', async e => {
    const del = e.target.closest('[data-del-photo]');
    if (!del) return;
    del.disabled = true;
    try {
      await api(`/api/provider/portfolio/${del.dataset.delPhoto}`, { method: 'DELETE' });
      await refresh();
      toast('Photo deleted.');
    } catch (err) { toast(err.message, 'danger'); }
    paintShopPhotos();
  });
  $('[data-back]', form).addEventListener('click', () => go(2));

  form.addEventListener('submit', e => {
    e.preventDefault();
    const cities = $$('[data-cities] input:checked').map(i => i.value);
    const shop = form.elements.has_shop.value;
    const errors = {};
    if (!cities.length) errors.cities = 'Choose at least one city';
    if (!shop) errors.has_shop = 'Choose one';
    const body = { has_shop: shop === 'yes' };
    if (shop === 'yes') {
      body.shop_name = form.elements.shop_name.value.trim();
      body.shop_area = form.elements.shop_area.value.trim();
      body.service_mode = form.elements.service_mode.value;
      if (body.shop_name.length < 2) errors.shop_name = 'Enter your shop name';
      if (!body.shop_area) errors.shop_area = 'Enter the area of your shop';
      if (!body.service_mode) errors.service_mode = 'Choose where you do the work';
    }
    if (localErrors(form, errors)) return;
    saveStep(form, async () => {
      await api('/api/provider/service-areas', { method: 'PUT', body: { cities } });
      await api('/api/provider/profile', { method: 'PATCH', body });
    });
  });

  return () => {
    const p = state.profile;
    const chosen = new Set(p.service_areas.length ? p.service_areas : [state.me.city].filter(Boolean));
    $('[data-cities]').innerHTML = state.cities.map(c => `
      <label class="su-pill"><input type="checkbox" value="${esc(c)}" ${chosen.has(c) ? 'checked' : ''}><span>${icon('map-pin')}${esc(c)}</span></label>`).join('');
    // A brand-new provider has not answered yet, so neither choice is ticked
    const answered = p.has_shop || p.service_areas.length > 0;
    $$('input[name="has_shop"]', form).forEach(r => { r.checked = answered && r.value === (p.has_shop ? 'yes' : 'no'); });
    form.elements.shop_name.value = p.shop_name || '';
    form.elements.shop_area.value = p.shop_area || '';
    $$('input[name="service_mode"]', form).forEach(r => { r.checked = p.has_shop && r.value === p.service_mode; });
    showShop();
    paintShopPhotos();
  };
}

// =====================================================================
// Step 4: working hours
// =====================================================================
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
export function timeLabel(t) {
  const [h, m] = t.split(':').map(Number);
  const ampm = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}
function timeOptions(selected) {
  const list = TIMES.includes(selected) || !selected ? TIMES : [...TIMES, selected].sort();
  return list.map(t => `<option value="${t}" ${t === selected ? 'selected' : ''}>${timeLabel(t)}</option>`).join('');
}

function paintHours(hours) {
  const byDay = new Map(hours.map(h => [h.day, h]));
  $('[data-hours]').innerHTML = DAYS.map((name, i) => {
    const day = i + 1;
    const h = byDay.get(day);
    return `<li class="su-hour ${h ? '' : 'is-closed'}" data-day="${day}">
      <span class="su-hour-day">${name}</span>
      <label class="su-switch su-switch-sm"><input type="checkbox" data-open ${h ? 'checked' : ''} aria-label="${name} open">
        <span class="su-switch-ui" aria-hidden="true"></span><span class="su-hour-state">${h ? 'Open' : 'Closed'}</span></label>
      <span class="su-hour-times">
        <select class="select" data-from aria-label="${name} opens at" ${h ? '' : 'disabled'}>${timeOptions(h ? h.open : '09:00')}</select>
        <span class="su-to">to</span>
        <select class="select" data-to aria-label="${name} closes at" ${h ? '' : 'disabled'}>${timeOptions(h ? h.close : '18:00')}</select>
      </span>
    </li>`;
  }).join('');
}
function readHours() {
  return $$('[data-hours] .su-hour').filter(li => $('[data-open]', li).checked).map(li => ({
    day: Number(li.dataset.day), open: $('[data-from]', li).value, close: $('[data-to]', li).value
  }));
}

function setUpStep4() {
  const form = stepForm(4);
  const list = $('[data-hours]');
  list.addEventListener('change', e => {
    setError(form, 'hours', '');
    const li = e.target.closest('.su-hour');
    if (e.target.matches('[data-open]')) {
      const on = e.target.checked;
      li.classList.toggle('is-closed', !on);
      $('.su-hour-state', li).textContent = on ? 'Open' : 'Closed';
      $$('select', li).forEach(sel => { sel.disabled = !on; });
    }
    li.classList.toggle('is-wrong', $('[data-open]', li).checked && $('[data-from]', li).value >= $('[data-to]', li).value);
  });
  $$('[data-preset]', form).forEach(btn => btn.addEventListener('click', () => {
    const all = btn.dataset.preset === 'all';
    paintHours(DAYS.map((_, i) => i + 1).filter(d => all || d <= 6)
      .map(day => ({ day, open: '09:00', close: all ? '21:00' : '18:00' })));
    setError(form, 'hours', '');
  }));
  $('[data-copy-first]', form).addEventListener('click', () => {
    const first = readHours()[0];
    if (!first) { setError(form, 'hours', 'Turn on at least one day first'); return; }
    paintHours(DAYS.map((_, i) => ({ day: i + 1, open: first.open, close: first.close })));
  });
  $('[data-back]', form).addEventListener('click', () => go(3));

  form.addEventListener('submit', e => {
    e.preventDefault();
    const hours = readHours();
    if (!hours.length) { localErrors(form, { hours: 'Turn on at least one day you work' }); return; }
    const bad = hours.find(h => h.open >= h.close);
    if (bad) { localErrors(form, { hours: `${DAYS[bad.day - 1]}: closing time must be after opening time` }); return; }
    saveStep(form, () => api('/api/provider/hours', { method: 'PUT', body: { hours } }));
  });

  return () => {
    const h = state.profile.hours;
    paintHours(h.length ? h : DAYS.map((_, i) => i + 1).filter(d => d <= 6).map(day => ({ day, open: '09:00', close: '18:00' })));
  };
}

// =====================================================================
// Step 5: services with prices, plus visit charge, warranty...
// =====================================================================
const rs = n => `Rs ${Number(n).toLocaleString('en-PK')}`;
let editingListing = null;          // null = adding a new one

function paintListings() {
  const listings = state.profile.listings;
  $('[data-listings]').innerHTML = listings.length ? listings.map(l => `
    <li class="su-listing ${l.is_active ? '' : 'is-off'}">
      <div class="su-listing-main">
        <b>${esc(l.title)}</b>
        <small>${esc(l.category_name)}${l.duration_estimate ? ` · ${esc(l.duration_estimate)}` : ''}</small>
        ${l.admin_hidden ? `<span class="badge badge-danger">Taken down by admin</span><small class="su-admin-note">${esc(l.admin_hidden_reason || '')} · Fix it and contact PakServe support.</small>`
          : l.is_active ? '' : '<span class="badge badge-muted">Hidden from customers</span>'}
      </div>
      <span class="su-listing-price">${rs(l.price_min)}${Number(l.price_max) > Number(l.price_min) ? ` – ${rs(l.price_max)}` : ''}</span>
      <span class="su-listing-btns">
        <button type="button" class="btn btn-ghost btn-sm" data-edit-listing="${l.listing_id}">${icon('pencil')}Edit</button>
        ${l.admin_hidden ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-toggle-listing="${l.listing_id}">${l.is_active ? 'Hide' : 'Show'}</button>`}
      </span>
    </li>`).join('') : '<li class="su-empty-row">No services yet. Add your first one below.</li>';
}

function openListingForm(listing) {
  const form = $('[data-step="5"]');
  const box = $('[data-listing-form]');
  editingListing = listing ? listing.listing_id : null;
  const cats = state.profile.categories;
  if (!cats.length) {
    setError(form, 'listings', 'Choose your services in step 2 first');
    return;
  }
  ['category_id', 'title', 'price_min', 'price_max', 'duration_estimate', 'description'].forEach(f => setError(form, f, ''));
  form.elements.l_category.innerHTML = cats.map(c => `<option value="${c.category_id}">${esc(c.name)}</option>`).join('');
  form.elements.l_category.value = listing ? listing.category_id : (cats.find(c => c.is_primary) || cats[0]).category_id;
  form.elements.l_title.value = listing ? listing.title : '';
  form.elements.l_min.value = listing ? Number(listing.price_min) : '';
  form.elements.l_max.value = listing ? Number(listing.price_max) : '';
  form.elements.l_duration.value = listing ? (listing.duration_estimate || '') : '';
  form.elements.l_desc.value = listing ? (listing.description || '') : '';
  $('[data-listing-form-title]').textContent = listing ? 'Edit service' : 'Add a service';
  box.hidden = false;
  $('[data-add-listing]').hidden = true;
  form.elements.l_title.focus();
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function closeListingForm() {
  $('[data-listing-form]').hidden = true;
  $('[data-add-listing]').hidden = state.profile.listings.length >= 20;
  editingListing = null;
}

function setUpStep5() {
  const form = stepForm(5);
  clearOnInput(form);
  $('[data-add-listing]').addEventListener('click', () => { setError(form, 'listings', ''); openListingForm(null); });
  $('[data-listing-cancel]').addEventListener('click', closeListingForm);
  $('[data-listings]').addEventListener('click', async e => {
    const ed = e.target.closest('[data-edit-listing]');
    const tg = e.target.closest('[data-toggle-listing]');
    if (ed) openListingForm(state.profile.listings.find(l => l.listing_id === Number(ed.dataset.editListing)));
    if (tg) {
      const l = state.profile.listings.find(x => x.listing_id === Number(tg.dataset.toggleListing));
      tg.disabled = true;
      try {
        await api(`/api/provider/listings/${l.listing_id}`, { method: 'PATCH', body: { is_active: !l.is_active } });
        await refresh();
        toast(l.is_active ? 'Hidden from customers.' : 'Shown to customers again.');
      } catch (err) { toast(err.message, 'danger'); }
      paintListings();
    }
  });

  const saveBtn = $('[data-listing-save]');
  saveBtn.addEventListener('click', async () => {
    const el = form.elements;
    const body = {
      category_id: Number(el.l_category.value),
      title: el.l_title.value.trim(),
      price_min: el.l_min.value.trim(),
      price_max: el.l_max.value.trim(),
      duration_estimate: el.l_duration.value.trim(),
      description: el.l_desc.value.trim()
    };
    const errors = {};
    if (body.title.length < 5) errors.title = body.title ? 'Title must be at least 5 characters' : 'Enter a title, e.g. "Ceiling fan installation"';
    for (const f of ['price_min', 'price_max']) {
      if (body[f] === '') errors[f] = 'Enter a price in rupees';
      else if (!/^\d+$/.test(body[f]) || Number(body[f]) > 10000000) errors[f] = 'Whole rupees only, e.g. 1500';
    }
    if (!errors.price_min && !errors.price_max && Number(body.price_max) < Number(body.price_min)) errors.price_max = 'Must be the same or more than "from"';
    if (localErrors(form, errors)) return;
    body.price_min = Number(body.price_min);
    body.price_max = Number(body.price_max);
    busy(saveBtn, true, 'Saving…');
    try {
      if (editingListing) await api(`/api/provider/listings/${editingListing}`, { method: 'PATCH', body });
      else await api('/api/provider/listings', { method: 'POST', body });
      await refresh();
      toast(editingListing ? 'Service updated.' : 'Service added.');
      closeListingForm();
      paintListings();
    } catch (err) {
      if (!(err instanceof ApiError && err.code === 'VALIDATION_ERROR' && showServerErrors(form, err.details))) toast(err.message, 'danger');
    } finally {
      busy(saveBtn, false);
    }
  });
  $('[data-back]', form).addEventListener('click', () => go(4));

  form.addEventListener('submit', e => {
    e.preventDefault();
    const el = form.elements;
    const errors = {};
    if (!state.profile.listings.some(l => l.is_active)) errors.listings = 'Add at least one service with a price';
    const num = (f, max, msg) => {
      const v = el[f].value.trim();
      if (v === '') return null;
      if (!/^\d+$/.test(v) || Number(v) > max) { errors[f] = msg; return null; }
      return Number(v);
    };
    const visit = num('visit_fee', 100000, 'Enter 0 to 100,000 rupees, or leave empty');
    const warranty = num('warranty_days', 365, 'Enter 0 to 365 days, or leave empty');
    if (localErrors(form, errors)) return;
    saveStep(form, () => api('/api/provider/profile', {
      method: 'PATCH',
      body: { price_negotiable: el.price_negotiable.checked, emergency_service: el.emergency_service.checked, visit_fee: visit, warranty_days: warranty }
    }));
  });

  return () => {
    const p = state.profile;
    const el = form.elements;
    el.price_negotiable.checked = Boolean(p.price_negotiable);
    el.emergency_service.checked = Boolean(p.emergency_service);
    el.visit_fee.value = p.visit_fee ?? '';
    el.warranty_days.value = p.warranty_days ?? '';
    closeListingForm();
    paintListings();
  };
}

// =====================================================================
// Step 6: languages, work photos, online dot
// =====================================================================
const LANGUAGES = ['Urdu', 'English', 'Punjabi', 'Saraiki', 'Sindhi', 'Pashto', 'Balochi'];
const LANG_URDU = { Urdu: 'اردو', English: 'انگریزی', Punjabi: 'پنجابی', Saraiki: 'سرائیکی', Sindhi: 'سندھی', Pashto: 'پشتو', Balochi: 'بلوچی' };
const MAX_PHOTOS = 10;

function paintWorkPhotos() {
  const all = state.profile.portfolio;
  const work = all.filter(x => x.photo_type === 'work');
  const tiles = work.map(ph => `
    <li class="su-photo-tile"><img src="${esc(ph.url)}" alt="${esc(ph.caption || 'Work photo')}" loading="lazy">
      ${ph.caption ? `<span class="su-photo-cap">${esc(ph.caption)}</span>` : ''}
      <button type="button" class="su-photo-del" data-del-work="${ph.image_id}" aria-label="Delete this photo">${icon('close')}</button></li>`);
  const room = MAX_PHOTOS - all.length;
  if (room > 0) {
    tiles.push(`<li class="su-add-work"><label class="su-photo-add">${icon('image')}<span>Add photo</span><small>${room} more allowed</small>
      <input type="file" accept="image/jpeg,image/png,image/webp" data-add-work></label>
      <input class="input su-caption" data-work-caption maxlength="150" placeholder="Caption (optional), e.g. DB box fitting" aria-label="Caption for the next photo"></li>`);
  }
  $('[data-work-photos]').innerHTML = tiles.join('');
  $('[data-work-count]').textContent = `(${work.length} added · up to ${MAX_PHOTOS} photos in total, shop photos included)`;
}

function setUpStep6() {
  const form = stepForm(6);
  clearOnInput(form);
  $('[data-languages]').innerHTML = LANGUAGES.map(l => `
    <label class="su-pill"><input type="checkbox" value="${l}"><span>${l}<small lang="ur" dir="rtl">${LANG_URDU[l]}</small></span></label>`).join('');

  const grid = $('[data-work-photos]');
  grid.addEventListener('change', async e => {
    if (!e.target.matches('[data-add-work]')) return;
    const file = e.target.files[0];
    if (!file) return;
    const tile = e.target.closest('label');
    const caption = $('[data-work-caption]', grid)?.value.trim();
    tile.classList.add('is-busy');
    tile.querySelector('span').textContent = 'Uploading…';
    setError(form, 'work_photos', '');
    try {
      await uploadImage('/api/provider/portfolio', file, { photo_type: 'work', caption });
      await refresh();
      toast('Work photo saved.');
    } catch (err) {
      setError(form, 'work_photos', (err.details && (err.details.image || err.details.caption)) || err.message);
    }
    paintWorkPhotos();
  });
  grid.addEventListener('click', async e => {
    const del = e.target.closest('[data-del-work]');
    if (!del) return;
    del.disabled = true;
    try {
      await api(`/api/provider/portfolio/${del.dataset.delWork}`, { method: 'DELETE' });
      await refresh();
      toast('Photo deleted.');
    } catch (err) { toast(err.message, 'danger'); }
    paintWorkPhotos();
  });
  $('[data-back]', form).addEventListener('click', () => go(5));

  form.addEventListener('submit', e => {
    e.preventDefault();
    const languages = $$('[data-languages] input:checked').map(i => i.value);
    if (!languages.length) { localErrors(form, { languages: 'Choose at least one language' }); return; }
    saveStep(form, () => api('/api/provider/profile', {
      method: 'PATCH', body: { languages, show_online: form.elements.show_online.checked }
    }));
  });

  return () => {
    const p = state.profile;
    const chosen = new Set(p.languages.length ? p.languages : ['Urdu']);
    $$('[data-languages] input').forEach(i => { i.checked = chosen.has(i.value); });
    form.elements.show_online.checked = Boolean(p.show_online);
    paintWorkPhotos();
  };
}

// =====================================================================
// Done
// =====================================================================
function fillDone() {
  const p = state.profile;
  const { percent, missing } = p.completeness;
  $('[data-done-ring]').innerHTML = `<b>${percent}%</b><small>complete</small>`;
  $('[data-done-ring]').style.setProperty('--p', percent);
  $('.su-done h2').textContent = percent === 100 ? 'Your profile is complete!' : 'Your profile is saved!';
  const statusText = {
    approved: 'Customers can find and book you now.',
    pending: 'Our team will check your profile soon. You will get a notification when it is approved.',
    rejected: 'Press "I fixed it, check again" at the top when your changes are done.',
    suspended: 'Your profile is paused. Please contact PakServe support.'
  }[p.status] || '';
  $('[data-done-text]').textContent = statusText;
  const stepOf = key => (STEPS.find(s => s.keys.includes(key)) || STEPS[0]).n;
  $('[data-done-missing]').innerHTML = missing.length
    ? `<li class="su-done-left">Still missing:</li>${missing.map(m => `<li><button type="button" class="chip" data-go="${stepOf(m.key)}">${icon('alert')}${esc(m.label)}</button></li>`).join('')}`
    : '';
  const prev = $('[data-done-preview]');
  prev.href = `/provider.html?id=${p.provider_id}`;
  prev.hidden = p.status !== 'approved';
}

const FILL = {};

// ---------- start ----------
async function start() {
  const me = await renderLayout();
  if (!me) {
    location.replace(`/login.html?next=${encodeURIComponent('/provider-setup.html')}`);
    return;
  }
  const gate = $('[data-gate]');
  if (me.role !== 'provider') {
    gate.innerHTML = `<div class="su-gate-box">${icon('briefcase')}<h1>This page is for service providers</h1>
      <p>You are logged in with a ${me.role === 'admin' ? 'admin' : 'customer'} account.</p>
      <a class="btn btn-primary" href="/dashboard.html">Go to my dashboard</a></div>`;
    return;
  }
  state.me = me;
  try {
    const [, cats, skills, cities] = await Promise.all([
      refresh(), api('/api/categories'), api('/api/skills'), api('/api/cities')
    ]);
    state.categories = sortCategories(cats);
    state.skills = skills;
    state.cities = cities;
  } catch (err) {
    gate.innerHTML = `<div class="su-gate-box">${icon('alert')}<h1>Could not load your profile</h1><p>${esc(err.message)}</p>
      <button type="button" class="btn btn-primary" data-reload>Try again</button></div>`;
    $('[data-reload]').addEventListener('click', () => location.reload());
    return;
  }

  $('[data-first-name]').textContent = String(me.full_name).split(/\s+/)[0];
  FILL[1] = setUpStep1();
  FILL[2] = setUpStep2();
  FILL[3] = setUpStep3();
  FILL[4] = setUpStep4();
  FILL[5] = setUpStep5();
  FILL[6] = setUpStep6();
  FILL[7] = fillDone;

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-go]');
    if (b) go(b.dataset.go);
  });
  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#step-(\d)$/);
    const n = m ? Number(m[1]) : location.hash === '#done' ? 7 : null;
    if (n && n !== state.step) go(n);
  });

  gate.hidden = true;
  $('[data-app]').hidden = false;
  const m = location.hash.match(/^#step-(\d)$/);
  // Start at the hash, or at the first step that is not finished yet
  const first = STEPS.find(s => !stepDone(s));
  go(m ? m[1] : location.hash === '#done' ? 7 : (first ? first.n : 7), { scroll: false });
}

start();

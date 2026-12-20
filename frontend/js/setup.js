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

  $('[data-mobile-step]').textContent = `Step ${state.step} of ${STEPS.length}: ${STEPS[state.step - 1].title}`;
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
  state.step = Math.min(Math.max(1, Number(n) || 1), STEPS.length);
  $$('[data-step]').forEach(el => { el.hidden = Number(el.dataset.step) !== state.step; });
  if (location.hash !== `#step-${state.step}`) history.replaceState(null, '', `#step-${state.step}`);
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
// Steps 4–6 (Part 2)
// =====================================================================
function laterStep(n) {
  return () => {
    const s = STEPS[n - 1];
    $(`[data-step="${n}"]`).innerHTML = `
      <header class="su-card-head"><span class="su-step-no">${n}</span><div><h2>${esc(s.title)}</h2><p>This step is coming in the next update.</p></div></header>
      <footer class="su-card-foot"><button type="button" class="btn btn-ghost" data-go="${n - 1}">${icon('arrow-right', 'su-back-icon')}Back</button><span></span></footer>`;
  };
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
  FILL[4] = laterStep(4);
  FILL[5] = laterStep(5);
  FILL[6] = laterStep(6);

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-go]');
    if (b) go(b.dataset.go);
  });
  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#step-(\d)$/);
    if (m && Number(m[1]) !== state.step) go(m[1]);
  });

  gate.hidden = true;
  $('[data-app]').hidden = false;
  const m = location.hash.match(/^#step-(\d)$/);
  // Start at the hash, or at the first step that is not finished yet
  const first = STEPS.find(s => !stepDone(s));
  go(m ? m[1] : (first ? first.n : 1), { scroll: false });
}

start();

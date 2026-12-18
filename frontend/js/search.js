// frontend/js/search.js
// Search results page. The address holds the search (?q=...&city=...&category=...),
// so results can be shared, bookmarked and opened from the home page.
// Searching again or picking a category updates the page without reloading it,
// and the browser's Back button goes back to the previous search.

import { renderLayout } from './layout.js';
import { api, ApiError } from './api.js';
import { esc, icon, categoryIcon, sortCategories } from './ui.js';
import { enhanceCityPicker, enhanceServiceSuggest } from './search-widgets.js';
import { providerCard, joinCard } from './provider-card.js';

renderLayout();

const form = document.querySelector('[data-search-form]');
const input = form.querySelector('[name="q"]');
const citySelect = form.querySelector('[name="city"]');
const categoryInput = form.querySelector('[name="category"]');
const chipsBox = document.querySelector('[data-cat-chips]');
const grid = document.querySelector('[data-results]');
const countEl = document.querySelector('[data-results-count]');
const titleEl = document.getElementById('results-title');
const crumbCurrent = document.querySelector('[data-crumb-current]');
const sortSelect = document.querySelector('[data-sort]');
const filtersBox = document.querySelector('[data-active-filters]');
const pager = document.querySelector('[data-pagination]');
const resultsTop = document.querySelector('.results');

const CITIES = [...citySelect.options].map(o => o.value).filter(Boolean);
const SORTS = [...sortSelect.options].map(o => o.value);   // rating, experience, price_low, newest
const PAGE_SIZE = 12;
const serviceParent = new Map();   // service name -> main category name
let categories = [];               // main categories, from the API
let request = 0;                   // so an older, slower answer never replaces a newer one

const picker = enhanceCityPicker(citySelect);
const sortPicker = enhanceCityPicker(sortSelect, { label: 'Sort results by', iconName: 'filter', firstIsAll: false });

// ---------- Reading and writing the search in the address ----------
function readState() {
  const p = new URLSearchParams(location.search);
  const category = Number.parseInt(p.get('category'), 10);
  const city = p.get('city') || '';
  const sort = p.get('sort') || '';
  const page = Number.parseInt(p.get('page'), 10);
  return {
    q: (p.get('q') || '').trim().slice(0, 100),
    city: CITIES.includes(city) ? city : '',   // ignore a city that is not in our list
    category: Number.isInteger(category) && category > 0 ? category : null,
    sort: SORTS.includes(sort) ? sort : 'rating',
    page: Number.isInteger(page) && page > 1 && page <= 1000 ? page : 1
  };
}

function toQuery(state) {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.city) p.set('city', state.city);
  if (state.category) p.set('category', String(state.category));
  if (state.sort && state.sort !== 'rating') p.set('sort', state.sort);   // "Top rated" is the default, so it stays out of the address
  if (state.page > 1) p.set('page', String(state.page));
  return p.toString();
}

const urlFor = (state) => { const qs = toQuery(state); return qs ? `/search.html?${qs}` : '/search.html'; };

function go(state, { scroll = false } = {}) {
  history.pushState(null, '', urlFor(state));
  show(state);
  if (scroll) resultsTop.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

// ---------- Page text (heading, browser tab, breadcrumb) ----------
const categoryName = (id) => categories.find(c => c.category_id === id)?.name || '';

function describe(state) {
  const cat = categoryName(state.category);
  const where = state.city ? ` in ${state.city}` : '';
  if (state.q && cat) return `“${state.q}” in ${cat}${where}`;
  if (state.q) return `Results for “${state.q}”${where}`;
  if (cat) return `${cat}${where || ' in Pakistan'}`;
  if (state.city) return `Local services in ${state.city}`;
  return 'Find trusted local services';
}

function updateText(state) {
  const heading = describe(state);
  titleEl.textContent = heading;
  document.title = state.q || state.category || state.city
    ? `${heading.replace(/[“”]/g, '"')} | PakServe`
    : 'Find Local Services in Pakistan | PakServe';
  const showCrumb = Boolean(state.q || state.category || state.city);
  crumbCurrent.hidden = !showCrumb;
  crumbCurrent.textContent = showCrumb ? heading.replace(/[“”]/g, '"') : '';
  if (showCrumb) crumbCurrent.setAttribute('aria-current', 'page'); else crumbCurrent.removeAttribute('aria-current');
}

// ---------- Form and category chips follow the address ----------
function syncControls(state) {
  input.value = state.q;
  citySelect.value = state.city;
  picker.sync();
  categoryInput.value = state.category || '';
  sortSelect.value = state.sort;
  sortPicker.sync();
  chipsBox.querySelectorAll('[data-cat]').forEach((chip) => {
    const on = (Number(chip.dataset.cat) || null) === state.category;
    chip.setAttribute('aria-pressed', String(on));
  });
}

function renderChips() {
  const chip = (id, name, iconName) =>
    `<button type="button" class="cat-chip" data-cat="${id || ''}" data-icon="${iconName}" aria-pressed="false">${icon(iconName)}<span>${esc(name)}</span></button>`;
  chipsBox.innerHTML = chip(null, 'All services', 'sparkles') +
    sortCategories(categories).map(c => chip(c.category_id, c.name, categoryIcon(c.name))).join('');
}

chipsBox.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-cat]');
  if (!btn) return;
  const state = readState();
  state.category = Number(btn.dataset.cat) || null;
  state.page = 1;
  go(state);
  btn.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  go({
    q: input.value.trim().slice(0, 100),
    city: CITIES.includes(citySelect.value) ? citySelect.value : '',
    category: readState().category,   // keep the chosen category
    sort: readState().sort,           // and the chosen order
    page: 1
  });
});

// Sort: a new order starts again from page 1
sortSelect.addEventListener('change', () => {
  const state = readState();
  state.sort = SORTS.includes(sortSelect.value) ? sortSelect.value : 'rating';
  state.page = 1;
  go(state);
});

// ---------- Active filter tags (each one can be removed with its ✕) ----------
function renderFilters(state) {
  const tags = [];
  if (state.q) tags.push({ key: 'q', icon: 'search', text: `“${state.q}”` });
  if (state.category) tags.push({ key: 'category', icon: categoryIcon(categoryName(state.category)), text: categoryName(state.category) || 'Category' });
  if (state.city) tags.push({ key: 'city', icon: 'map-pin', text: state.city });
  filtersBox.hidden = !tags.length;
  filtersBox.innerHTML = tags.length
    ? `<span class="af-label">Filters:</span>` + tags.map(t =>
        `<button type="button" class="af-tag" data-remove="${t.key}" aria-label="Remove filter: ${esc(t.text.replace(/[“”]/g, ''))}">${icon(t.icon)}<span>${esc(t.text)}</span>${icon('close', 'af-x')}</button>`).join('') +
      (tags.length > 1 ? `<a class="af-clear" href="/search.html" data-clear>Clear all</a>` : '')
    : '';
}

filtersBox.addEventListener('click', (e) => {
  const tag = e.target.closest('[data-remove]');
  const clear = e.target.closest('[data-clear]');
  if (!tag && !clear) return;
  e.preventDefault();
  const state = readState();
  if (clear) { state.q = ''; state.city = ''; state.category = null; }
  else if (tag.dataset.remove === 'category') state.category = null;
  else state[tag.dataset.remove] = '';
  state.page = 1;
  go(state);
});

// ---------- Pages: ‹ 1 … 4 5 6 … 12 › (real links, so they also work when opened in a new tab) ----------
function pageNumbers(current, last) {
  const set = new Set([1, last, current - 1, current, current + 1].filter(n => n >= 1 && n <= last));
  const sorted = [...set].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => { if (i && n - sorted[i - 1] > 1) out.push('…'); out.push(n); });
  return out;
}

function renderPager(state, pages) {
  pager.hidden = pages <= 1;
  if (pages <= 1) { pager.innerHTML = ''; return; }
  const link = (n, label, cls = '', aria = '') =>
    `<a class="pg ${cls}" href="${urlFor({ ...state, page: n })}" data-page="${n}" ${aria}>${label}</a>`;
  const prev = state.page > 1
    ? link(state.page - 1, `${icon('chevron-right', 'pg-flip')}<span>Previous</span>`, 'pg-step', 'rel="prev"')
    : `<span class="pg pg-step is-off" aria-hidden="true">${icon('chevron-right', 'pg-flip')}<span>Previous</span></span>`;
  const next = state.page < pages
    ? link(state.page + 1, `<span>Next</span>${icon('chevron-right')}`, 'pg-step', 'rel="next"')
    : `<span class="pg pg-step is-off" aria-hidden="true"><span>Next</span>${icon('chevron-right')}</span>`;
  const nums = pageNumbers(state.page, pages).map(n => n === '…'
    ? '<span class="pg-gap" aria-hidden="true">…</span>'
    : n === state.page
      ? `<span class="pg is-current" aria-current="page"><span class="visually-hidden">Page </span>${n}</span>`
      : link(n, `<span class="visually-hidden">Page </span>${n}`));
  pager.innerHTML = prev + `<span class="pg-nums">${nums.join('')}</span>` + `<span class="pg-mobile" aria-hidden="true">Page ${state.page} of ${pages}</span>` + next;
}

pager.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-page]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;   // let "open in new tab" work normally
  e.preventDefault();
  go({ ...readState(), page: Number(a.dataset.page) }, { scroll: true });
});

window.addEventListener('popstate', () => show(readState()));

// ---------- Results ----------
function emptyState(state) {
  const tips = [];
  if (state.q) tips.push('check the spelling or try a shorter word');
  if (state.city) tips.push('try <b>All cities</b>');
  if (state.category) tips.push('try <b>All services</b>');
  return `
    <li class="results-empty">
      <span class="results-empty-icon">${icon('search')}</span>
      <div>
        <h2>No approved providers found</h2>
        <p>${tips.length ? `You could ${tips.join(', or ')}.` : 'New providers join every week. Please check again soon.'}</p>
        <a class="btn btn-outline btn-sm" href="/search.html">${icon('sparkles')}Show all services</a>
      </div>
    </li>` + joinCard;
}

async function show(state) {
  const mine = ++request;
  syncControls(state);
  updateText(state);
  renderFilters(state);
  grid.setAttribute('aria-busy', 'true');
  countEl.textContent = 'Searching…';

  const qs = new URLSearchParams({ sort: state.sort, limit: String(PAGE_SIZE), page: String(state.page) });
  if (state.q) qs.set('q', state.q);
  if (state.city) qs.set('city', state.city);
  if (state.category) qs.set('category', String(state.category));

  try {
    const data = await api(`/api/search?${qs}`);
    if (mine !== request) return;
    const n = data.total;
    // A page number past the end (e.g. an old link): go to the last page instead
    if (!data.results.length && n > 0 && state.page > data.pages) {
      const last = { ...state, page: data.pages };
      history.replaceState(null, '', urlFor(last));
      return show(last);
    }
    const from = (state.page - 1) * data.limit + 1;   // page size as the server used it
    const to = from + data.results.length - 1;
    countEl.innerHTML = !n ? 'No providers found'
      : data.pages > 1 ? `Showing <b>${from === to ? from : `${from}–${to}`}</b> of <b>${n}</b> approved providers`
      : `<b>${n}</b> approved ${n === 1 ? 'provider' : 'providers'} found`;
    grid.innerHTML = data.results.length
      ? data.results.map(p => providerCard(p, serviceParent)).join('') + (state.page >= data.pages ? joinCard : '')
      : emptyState(state);
    renderPager(state, n ? data.pages : 0);
  } catch (err) {
    if (mine !== request) return;
    const msg = err instanceof ApiError && err.status === 400
      ? 'That search could not be understood. Please try different words.'
      : 'Could not load results. Please check your connection.';
    countEl.textContent = '';
    renderPager(state, 0);
    grid.innerHTML = `<li class="results-empty alert alert-danger">${icon('alert')}<div><p>${msg}</p><button type="button" class="btn btn-outline btn-sm" data-retry>Try again</button></div></li>`;
    grid.querySelector('[data-retry]').addEventListener('click', () => show(readState()));
  } finally {
    if (mine === request) grid.setAttribute('aria-busy', 'false');
  }
}

// ---------- Start ----------
api('/api/categories').then((parents) => {
  categories = parents;
  parents.forEach(p => p.subcategories.forEach(s => serviceParent.set(s.name, p.name)));
  renderChips();
  enhanceServiceSuggest(input, parents);
  renderFilters(readState());
}).catch(() => {
  chipsBox.hidden = true;   // the search still works without the chips
}).finally(() => show(readState()));

// frontend/js/home.js
// Home page: draws the shared header/footer and turns on the friendly search dropdowns.

import { renderLayout } from './layout.js';
import { api } from './api.js';
import { esc, icon, categoryIcon, categoryUrdu, sortCategories } from './ui.js';
import { providerCard, joinCard } from './provider-card.js';
import { enhanceCityPicker, enhanceServiceSuggest } from './search-widgets.js';
import { mountAssistant } from './assistant.js';

renderLayout();
mountAssistant(document.querySelector('.assist'));

enhanceCityPicker(document.querySelector('[data-cities]'));

// Service suggestions come from the real categories in the database
// Section 2: one colourful card per main category, linked to a search for that category
const grid = document.querySelector('[data-categories]');
const serviceParent = new Map();   // service name -> main category name (filled when categories load)

function categoryCard(c) {
  const subs = c.subcategories.map(s => s.name);
  const preview = subs.slice(0, 3).join(' · ') + (subs.length > 3 ? ` +${subs.length - 3} more` : '');
  const name = categoryIcon(c.name);
  return `
    <li>
      <a class="cat-card" data-icon="${name}" href="/search.html?category=${c.category_id}">
        <span class="cat-icon">${icon(name)}</span>
        <span class="cat-text">
          <span class="cat-name">${esc(c.name)}</span>
          <span class="cat-urdu urdu" lang="ur">${esc(categoryUrdu(c.name))}</span>
          <span class="cat-subs">${esc(preview)}</span>
        </span>
        <span class="cat-foot"><span class="cat-count">${subs.length} services</span><span class="cat-go">${icon('arrow-right')}</span></span>
        <span class="cat-watermark">${icon(name)}</span>
      </a>
    </li>`;
}

function showCategoriesError() {
  grid.innerHTML = `<li class="cat-error alert alert-danger">${icon('alert')}<span>Could not load categories. <button type="button" class="btn btn-outline btn-sm" data-retry>Try again</button></span></li>`;
  grid.querySelector('[data-retry]').addEventListener('click', loadCategories);
}

function loadCategories() {
  grid.setAttribute('aria-busy', 'true');
  return api('/api/categories').then((parents) => {
    parents.forEach(p => p.subcategories.forEach(s => serviceParent.set(s.name, p.name)));
    providersReady.then(() => refreshProviderIcons());
    grid.innerHTML = sortCategories(parents).map(categoryCard).join('');
    grid.setAttribute('aria-busy', 'false');
    enhanceServiceSuggest(document.querySelector('.search-input'), parents);
  }).catch(() => {
    grid.setAttribute('aria-busy', 'false');
    showCategoriesError();   // the search box still works as a plain text box
  });
}
loadCategories();

// Section 3: show the steps one after another when they scroll into view
const revealItems = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window && revealItems.length) {
  document.documentElement.classList.add('js-reveal');
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); } });
  }, { threshold: 0.2 });
  revealItems.forEach((el) => io.observe(el));
}

// Section 4: approved providers from the database, with city tabs
const proGrid = document.querySelector('[data-providers]');
const tabs = [...document.querySelectorAll('.city-tabs [role="tab"]')];
let providersReady = Promise.resolve();
let currentCity = '';

function refreshProviderIcons() {
  proGrid.querySelectorAll('.pro-service').forEach((el) => {
    el.querySelector('.pro-service-icon').innerHTML = icon(categoryIcon(serviceParent.get(el.dataset.service)));
  });
}

function loadProviders(city = '') {
  currentCity = city;
  proGrid.setAttribute('aria-busy', 'true');
  const qs = new URLSearchParams({ sort: 'rating', limit: '7' });
  if (city) qs.set('city', city);
  providersReady = api(`/api/search?${qs}`).then((data) => {
    if (city !== currentCity) return;   // a newer tab was clicked meanwhile
    const list = data.results.map(p => providerCard(p, serviceParent)).join('');
    proGrid.innerHTML = list
      ? list + joinCard
      : `<li class="pro-empty">${icon('users')}<p><b>No approved providers in ${esc(city)} yet.</b><br>Know a skilled worker there? Tell them about PakServe.</p></li>` + joinCard;
  }).catch(() => {
    proGrid.innerHTML = `<li class="pro-empty alert alert-danger">${icon('alert')}<p>Could not load providers. <button type="button" class="btn btn-outline btn-sm" data-retry-pro>Try again</button></p></li>`;
    proGrid.querySelector('[data-retry-pro]').addEventListener('click', () => loadProviders(currentCity));
  }).finally(() => proGrid.setAttribute('aria-busy', 'false'));
}

tabs.forEach((tab) => tab.addEventListener('click', () => {
  tabs.forEach(t => t.setAttribute('aria-selected', String(t === tab)));
  loadProviders(tab.dataset.city);
}));
// Left/right arrow keys move between the city tabs
document.querySelector('.city-tabs').addEventListener('keydown', (e) => {
  const i = tabs.indexOf(document.activeElement);
  if (i < 0 || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  next.focus(); next.click();
});
loadProviders();

// frontend/js/search-widgets.js
// Friendly replacements for the browser's plain dropdowns, used on the home page and the search page.
// Both are "progressive enhancement": without JavaScript the normal <select> and text box still work,
// and the real form fields are still what gets submitted.

import { esc, icon, categoryIcon } from './ui.js';

let uid = 0;

// ---------------------------------------------------------------- City picker
// Turns <select data-cities> into a button with a styled list. The <select> stays in the form (hidden).
export function enhanceCityPicker(select, opts = {}) {
  const { label = 'Choose a city', iconName = 'map-pin', firstIsAll = true } = opts;
  if (!select || select.dataset.enhanced) return { sync() {} };
  select.dataset.enhanced = '1';
  const id = `picker-list-${++uid}`;
  const field = select.closest('.search-field');
  field.classList.add('has-picker');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'picker-button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', id);
  button.innerHTML = `<span class="picker-label"></span>${icon('chevron-down', 'picker-chevron')}`;

  const list = document.createElement('ul');
  list.className = 'picker-list';
  list.id = id;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  if (firstIsAll) list.classList.add('first-is-all');
  list.tabIndex = -1;
  list.hidden = true;
  list.innerHTML = [...select.options].map((o, i) => `
    <li role="option" id="${id}-${i}" data-index="${i}" aria-selected="${o.selected}">
      ${icon(iconName, 'picker-pin')}<span>${esc(o.text)}</span>${icon('check-circle', 'picker-check')}
    </li>`).join('');

  select.classList.add('visually-hidden');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  field.append(button, list);

  const items = [...list.children];
  let active = select.selectedIndex;

  function showLabel() { button.querySelector('.picker-label').textContent = select.options[select.selectedIndex].text; }
  function setActive(i) {
    active = (i + items.length) % items.length;
    items.forEach((li, n) => li.classList.toggle('is-active', n === active));
    list.setAttribute('aria-activedescendant', items[active].id);
    items[active].scrollIntoView({ block: 'nearest' });
  }
  function open() {
    list.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    field.classList.add('is-open');
    setActive(select.selectedIndex);
    list.focus();
  }
  function close(focusButton = true) {
    if (list.hidden) return;
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    field.classList.remove('is-open');
    if (focusButton) button.focus();
  }
  function choose(i) {
    select.selectedIndex = i;
    items.forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    showLabel();
    close();
  }

  button.addEventListener('click', () => (list.hidden ? open() : close()));
  button.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); open(); }
  });
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[role="option"]');
    if (li) choose(Number(li.dataset.index));
  });
  list.addEventListener('mousemove', (e) => {
    const li = e.target.closest('li[role="option"]');
    if (li && Number(li.dataset.index) !== active) setActive(Number(li.dataset.index));
  });
  list.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(items.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') { close(false); }
    else if (e.key.length === 1) { // type a letter to jump to a city
      const start = active + 1;
      const order = [...items.slice(start), ...items.slice(0, start)];
      const hit = order.find(li => li.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase()));
      if (hit) setActive(Number(hit.dataset.index));
    }
  });
  document.addEventListener('click', (e) => { if (!field.contains(e.target)) close(false); });
  showLabel();

  // Call sync() after changing select.value in code (e.g. the Back button), to update the button and list
  function sync() {
    items.forEach((li, n) => li.setAttribute('aria-selected', String(n === select.selectedIndex)));
    showLabel();
  }
  return { sync };
}

// ---------------------------------------------------------------- Service suggestions
// Shows matching services, grouped by category with a picture icon, under the search box.
export function enhanceServiceSuggest(input, parents) {
  if (!input || input.dataset.enhanced) return;
  input.dataset.enhanced = '1';
  const id = `service-list-${++uid}`;
  const field = input.closest('.search-field');
  input.removeAttribute('list'); // switch off the browser's plain list
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', id);

  const panel = document.createElement('div');
  panel.className = 'suggest-panel';
  panel.id = id;
  panel.setAttribute('role', 'listbox');
  panel.setAttribute('aria-label', 'Service suggestions');
  panel.hidden = true;
  field.append(panel);

  const groups = parents.map(p => ({ name: p.name, icon: categoryIcon(p.name), subs: p.subcategories.map(s => s.name) }));
  let options = [];
  let active = -1;

  function mark(text, q) {
    if (!q) return esc(text);
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return esc(text);
    return `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
  }

  function render() {
    const q = input.value.trim();
    const ql = q.toLowerCase();
    let html = '';
    let n = 0;
    for (const g of groups) {
      const groupHit = ql && g.name.toLowerCase().includes(ql);
      const subs = !ql ? g.subs.slice(0, 3) : g.subs.filter(s => groupHit || s.toLowerCase().includes(ql));
      if (!subs.length) continue;
      html += `<div class="suggest-group" role="presentation"><div class="suggest-head" role="presentation"><span class="suggest-icon">${icon(g.icon)}</span><span>${mark(g.name, q)}</span></div>`;
      html += subs.map(s => `<div class="suggest-item" role="option" id="${id}-${n++}" data-value="${esc(s)}" aria-selected="false"><span class="suggest-label">${mark(s, q)}</span>${icon('arrow-right', 'suggest-go')}</div>`).join('');
      html += '</div>';
    }
    if (!n) html = `<div class="suggest-empty">${icon('search')}<span>No exact match. Press <strong>Search</strong> to look for “${esc(q)}”.</span></div>`;
    panel.innerHTML = (!ql ? '<p class="suggest-title">Popular services</p>' : '') + html;
    options = [...panel.querySelectorAll('.suggest-item')];
    active = -1;
    input.removeAttribute('aria-activedescendant');
  }
  function open() { render(); panel.hidden = false; field.classList.add('is-open'); input.setAttribute('aria-expanded', 'true'); }
  function close() { panel.hidden = true; field.classList.remove('is-open'); input.setAttribute('aria-expanded', 'false'); active = -1; }
  function setActive(i) {
    if (!options.length) return;
    active = (i + options.length) % options.length;
    options.forEach((o, n) => { o.classList.toggle('is-active', n === active); o.setAttribute('aria-selected', String(n === active)); });
    input.setAttribute('aria-activedescendant', options[active].id);
    options[active].scrollIntoView({ block: 'nearest' });
  }
  function choose(el) { input.value = el.dataset.value; close(); input.focus(); }

  input.addEventListener('focus', open);
  input.addEventListener('input', open);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (panel.hidden) open(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter' && !panel.hidden && active >= 0) { e.preventDefault(); choose(options[active]); }
    else if (e.key === 'Escape') {
      // A search box clears its text on Esc. When the list is open, Esc should only close the list.
      if (!panel.hidden) { e.preventDefault(); close(); }
    }
    else if (e.key === 'Tab') { close(); }
  });
  panel.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the box
  panel.addEventListener('click', (e) => { const el = e.target.closest('.suggest-item'); if (el) choose(el); });
  document.addEventListener('click', (e) => { if (!field.contains(e.target)) close(); });
}

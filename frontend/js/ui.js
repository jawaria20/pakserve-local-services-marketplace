// frontend/js/ui.js
// Small shared helpers for building pages safely.

// Escapes text before putting it into HTML, so names or reviews typed by
// users can never run as code (protection against XSS).
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// <svg class="icon"><use href="/assets/icons.svg#name"></use></svg>
export function icon(name, extraClass = '') {
  return `<svg class="icon ${extraClass}" aria-hidden="true"><use href="/assets/icons.svg#${name}"></use></svg>`;
}

// "Bilal Ahmed (Demo)" -> "BA"
export function initials(name) {
  return String(name || '?').replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
}

// 1500 -> "Rs 1,500"
export function rupees(n) {
  return `Rs ${Number(n).toLocaleString('en-PK')}`;
}

// A message box that disappears by itself
export function toast(message, type = 'success') {
  let area = document.querySelector('.toast-area');
  if (!area) {
    area = document.createElement('div');
    area.className = 'toast-area';
    area.setAttribute('role', 'status');
    area.setAttribute('aria-live', 'polite');
    document.body.append(area);
  }
  const names = { success: 'check-circle', danger: 'alert', warning: 'alert', info: 'info' };
  const el = document.createElement('div');
  el.className = `alert alert-${type} toast`;
  el.innerHTML = `${icon(names[type] || 'info')}<span>${esc(message)}</span>`;
  area.append(el);
  setTimeout(() => el.remove(), 4500);
}

// Category name -> icon (for people who read pictures faster than words)
const CATEGORY_ICONS = {
  'Home Repair & Maintenance': 'cat-home', 'Electrical Services': 'cat-electric', 'Plumbing': 'cat-plumbing',
  'AC & Appliance Repair': 'cat-ac', 'Cleaning Services': 'cat-cleaning', 'Beauty & Personal Care': 'cat-beauty',
  'Education & Tutoring': 'cat-education', 'IT & Computer Services': 'cat-it', 'Moving & Transportation': 'cat-moving',
  'Event & Photography Services': 'cat-event'
};
export function categoryIcon(name) { return CATEGORY_ICONS[name] || 'briefcase'; }

// Urdu names, shown under the English name for people who read Urdu more easily
const CATEGORY_URDU = {
  'Home Repair & Maintenance': 'گھر کی مرمت', 'Electrical Services': 'بجلی کا کام', 'Plumbing': 'پلمبنگ',
  'AC & Appliance Repair': 'اے سی اور آلات کی مرمت', 'Cleaning Services': 'صفائی', 'Beauty & Personal Care': 'بیوٹی اور گرومنگ',
  'Education & Tutoring': 'تعلیم اور ٹیوشن', 'IT & Computer Services': 'کمپیوٹر اور آئی ٹی', 'Moving & Transportation': 'سامان کی منتقلی',
  'Event & Photography Services': 'تقریبات اور فوٹوگرافی'
};
export function categoryUrdu(name) { return CATEGORY_URDU[name] || ''; }

// Show the most-needed categories first (the API sorts by name)
const CATEGORY_ORDER = Object.keys(CATEGORY_ICONS);
export function sortCategories(list) {
  const rank = (n) => { const i = CATEGORY_ORDER.indexOf(n); return i < 0 ? 99 : i; };
  return [...list].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

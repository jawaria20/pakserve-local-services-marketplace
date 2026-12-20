// frontend/js/dash-common.js
// Pieces shared by the customer, provider and admin dashboards.

import { esc, icon, rupees } from './ui.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const STATUS = {
  pending:     { label: 'New request', short: 'New', tone: 'gold', icon: 'bell' },
  accepted:    { label: 'Accepted', short: 'Accepted', tone: 'info', icon: 'calendar-check' },
  in_progress: { label: 'Work started', short: 'In progress', tone: 'violet', icon: 'zap' },
  completed:   { label: 'Completed', short: 'Completed', tone: 'success', icon: 'check-circle' },
  cancelled:   { label: 'Cancelled', short: 'Cancelled', tone: 'muted', icon: 'close' }
};

export function statusBadge(status, label) {
  const s = STATUS[status] || { label: status, tone: 'muted', icon: 'info' };
  return `<span class="db-badge db-badge-${s.tone}">${icon(s.icon)}${esc(label || s.label)}</span>`;
}

// "2026-12-21 10:30:00" is Pakistan time as written. Read the parts
// directly, so the result is the same on any computer's time zone.
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function parseWhen(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return { y, mo, d, h, mi, weekday: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() };
}
export function formatWhen(s, { time = true } = {}) {
  const w = parseWhen(s);
  if (!w) return '';
  const h12 = w.h % 12 === 0 ? 12 : w.h % 12;
  const t = `${h12}:${String(w.mi).padStart(2, '0')} ${w.h < 12 ? 'am' : 'pm'}`;
  return `${DAY[w.weekday]} ${w.d} ${MON[w.mo - 1]}${time ? `, ${t}` : ''}`;
}
// Today in Pakistan, as "YYYY-MM-DD"
export function pakistanToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function whenHint(s) {
  const w = parseWhen(s);
  if (!w) return '';
  const date = `${w.y}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
  const today = pakistanToday();
  if (date === today) return 'Today';
  const t = new Date(`${today}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1);
  if (date === t.toISOString().slice(0, 10)) return 'Tomorrow';
  return '';
}

export function priceRange(l) {
  return l.price_max > l.price_min ? `${rupees(l.price_min)} – ${rupees(l.price_max)}` : rupees(l.price_min);
}

// Pakistani mobile 03xx… → WhatsApp link (92…)
export function whatsappLink(phone, text = '') {
  const d = String(phone || '').replace(/\D/g, '');
  if (!/^03\d{9}$/.test(d)) return null;
  return `https://wa.me/92${d.slice(1)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function stars(rating) {
  const r = Math.round(Number(rating) || 0);
  return `<span class="db-stars" aria-label="${r} out of 5 stars">${[1, 2, 3, 4, 5].map(i => icon(i <= r ? 'star-solid' : 'star')).join('')}</span>`;
}

export function emptyState(ic, title, text, action = '') {
  return `<div class="db-empty"><span class="db-empty-icon">${icon(ic)}</span><h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`;
}

export function pager(page, pages) {
  if (pages <= 1) return '';
  return `<nav class="db-pager" aria-label="Pages">
    <button type="button" class="btn btn-ghost btn-sm" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button>
    <span>Page ${page} of ${pages}</span>
    <button type="button" class="btn btn-ghost btn-sm" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Next</button>
  </nav>`;
}

// A small window that asks for a reason (cancel, decline, reject...).
// Resolves with the text, or null if closed.
export function askReason({ title, text, label = 'Reason', min = 0, max = 255, confirm = 'Confirm', tone = 'danger', placeholder = '' }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'db-dialog';
    dlg.innerHTML = `<form method="dialog" class="db-dialog-form" novalidate>
      <h2>${esc(title)}</h2>
      ${text ? `<p>${esc(text)}</p>` : ''}
      <label class="field"><span>${esc(label)}${min ? '' : ' <small>(optional)</small>'}</span>
        <textarea class="textarea" name="reason" rows="3" maxlength="${max}" placeholder="${esc(placeholder)}"></textarea>
        <small class="field-error" data-err></small></label>
      <div class="db-dialog-btns">
        <button type="button" class="btn btn-ghost" data-close>Go back</button>
        <button type="submit" class="btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}">${esc(confirm)}</button>
      </div></form>`;
    document.body.append(dlg);
    const ta = dlg.querySelector('textarea');
    const err = dlg.querySelector('[data-err]');
    let result = null;
    dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    dlg.querySelector('form').addEventListener('submit', e => {
      const v = ta.value.trim();
      if (v.length < min) {
        e.preventDefault();
        err.innerHTML = `${icon('alert', 'icon-sm')}Please write at least ${min} characters (${min - v.length} more)`;
        ta.focus();
        return;
      }
      result = v;
    });
    ta.addEventListener('input', () => { err.innerHTML = ''; });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    dlg.showModal();
    ta.focus();
  });
}

// Re-run fn every `ms` while the tab is visible (new requests show up
// by themselves, and the provider's "online" dot stays fresh).
export function whileVisible(fn, ms = 60000) {
  let timer = null;
  const tick = () => { if (document.visibilityState === 'visible') fn(); };
  const startTimer = () => { clearInterval(timer); timer = setInterval(tick, ms); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { fn(); startTimer(); } });
  startTimer();
}

// Yes / no window for actions that matter (mark completed, approve...)
export function askConfirm({ title, text, confirm = 'Yes', tone = 'primary' }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'db-dialog';
    dlg.innerHTML = `<form method="dialog" class="db-dialog-form">
      <h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
      <div class="db-dialog-btns">
        <button type="button" class="btn btn-ghost" data-close>Go back</button>
        <button type="submit" class="btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}" data-yes>${esc(confirm)}</button>
      </div></form>`;
    document.body.append(dlg);
    let yes = false;
    dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    dlg.querySelector('form').addEventListener('submit', () => { yes = true; });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(yes); });
    dlg.showModal();
    dlg.querySelector('[data-yes]').focus();
  });
}

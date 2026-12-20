// frontend/js/auth-ui.js
// Small helpers shared by the log in, sign up, verify email and reset
// password pages.

import { esc, icon } from './ui.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const BAD_EMAIL = 'This email does not look right. Example: ali@gmail.com';

// Only follow ?next= when it is a page on THIS site. "//evil.com" or
// "https://evil.com" would send people to another website.
export function safeNext(raw) {
  if (!raw || typeof raw !== 'string') return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  if (/[\u0000-\u001F]/.test(raw)) return null;
  if (/^\/(login|register|verify-email|reset-password)\.html/.test(raw)) return null;
  return raw;
}

// Show one panel of the card, hide the others
export function showPanel(name, { focus = true } = {}) {
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== name; });
  if (!focus || name === 'loading') return;
  const panel = document.querySelector(`[data-panel="${name}"]`);
  const first = panel && (panel.querySelector('input:not([type=hidden])') || panel.querySelector('h2'));
  if (first) {
    if (first.tagName === 'H2') first.setAttribute('tabindex', '-1');
    first.focus({ preventScroll: true });
  }
}

export function setError(form, field, message) {
  const box = form.querySelector(`[data-field="${field}"]`);
  if (!box) return false;
  box.classList.toggle('has-error', !!message);
  const input = box.querySelector('input, select, textarea');
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
  box.querySelector('[data-err]').innerHTML = message ? `${icon('alert', 'icon-sm')}${esc(message)}` : '';
  return true;
}

export function clearErrors(form) {
  form.querySelectorAll('[data-field]').forEach(b => setError(form, b.dataset.field, ''));
}

// Clear a field's error as soon as the user changes it
export function clearOnInput(form) {
  const clear = e => {
    const f = e.target.closest('[data-field]');
    if (f) setError(form, f.dataset.field, '');
  };
  form.addEventListener('input', clear);
  form.addEventListener('change', clear);
}

// Put server messages ({ field: message }) under the right boxes.
// Returns true when at least one box got a message.
export function showServerErrors(form, details) {
  let shown = false;
  for (const [f, msg] of Object.entries(details || {})) {
    if (setError(form, f, Array.isArray(msg) ? msg[0] : msg)) shown = true;
  }
  if (shown) form.querySelector('[aria-invalid="true"]')?.focus();
  return shown;
}

export function alertBox(box, type, html) {
  if (!html) { box.hidden = true; box.innerHTML = ''; return; }
  const ic = { danger: 'alert', warning: 'alert', success: 'check-circle', info: 'info' }[type];
  box.className = `auth-alert alert alert-${type}`;
  box.innerHTML = `${icon(ic)}<div>${html}</div>`;
  box.hidden = false;
}

export function busy(btn, on, text) {
  btn.disabled = on;
  btn.setAttribute('aria-busy', on ? 'true' : 'false');
  const label = btn.querySelector('span');
  if (!btn.dataset.label) btn.dataset.label = label.textContent;
  label.textContent = on ? text : btn.dataset.label;
}

// The eye button next to a password box
export function passwordEye(button, input) {
  button.addEventListener('click', () => {
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    button.setAttribute('aria-pressed', String(!showing));
    button.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    button.querySelector('use').setAttribute('href', `/assets/icons.svg#${showing ? 'eye' : 'eye-off'}`);
    input.focus();
  });
}

// Same password rules as the server (8 to 64, a letter, a number)
export function passwordRules(pw) {
  return { length: pw.length >= 8 && pw.length <= 64, letter: /[A-Za-z]/.test(pw), number: /[0-9]/.test(pw) };
}
export function passwordProblem(pw) {
  if (!pw) return 'Create a password';
  const r = passwordRules(pw);
  if (!r.length) return pw.length > 64 ? 'Password must be at most 64 characters' : 'Password must be at least 8 characters';
  if (!r.letter) return 'Add at least one letter';
  if (!r.number) return 'Add at least one number';
  return '';
}
// Live ticks under the password box
export function wireRuleList(input, list) {
  const update = () => {
    const r = passwordRules(input.value);
    list.querySelectorAll('[data-rule]').forEach(li => li.classList.toggle('ok', r[li.dataset.rule]));
  };
  input.addEventListener('input', update);
  update();
}

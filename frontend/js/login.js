// frontend/js/login.js
// Log in page: log in, forgot password, and "already logged in".
// After logging in the user goes back to where they came from (?next=)
// or to their dashboard.

import { api, ApiError, getMe } from './api.js';
import { renderLayout } from './layout.js';
import { esc, icon, toast } from './ui.js';

const $ = (sel, root = document) => root.querySelector(sel);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Only follow ?next= when it is a page on THIS site. "//evil.com" or
// "https://evil.com" would send people to another website after login.
export function safeNext(raw) {
  if (!raw || typeof raw !== 'string') return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  if (/[\u0000-\u001F]/.test(raw)) return null;
  if (raw.startsWith('/login.html') || raw.startsWith('/register.html')) return null;
  return raw;
}
const params = new URLSearchParams(location.search);
const next = safeNext(params.get('next'));
const goTo = () => next || '/dashboard.html';

// ---------- panels ----------
function show(name) {
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== name; });
  const first = $(`[data-panel="${name}"] input`);
  if (first && document.activeElement !== first && name !== 'loading') first.focus({ preventScroll: true });
}

// ---------- form helpers ----------
function setError(form, field, message) {
  const box = form.querySelector(`[data-field="${field}"]`);
  if (!box) return false;
  box.classList.toggle('has-error', !!message);
  const input = box.querySelector('input');
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
  box.querySelector('[data-err]').innerHTML = message ? `${icon('alert', 'icon-sm')}${esc(message)}` : '';
  return true;
}
function clearErrors(form) {
  form.querySelectorAll('[data-field]').forEach(b => setError(form, b.dataset.field, ''));
}
function alertBox(box, type, html) {
  if (!html) { box.hidden = true; box.innerHTML = ''; return; }
  const ic = { danger: 'alert', warning: 'alert', success: 'check-circle', info: 'info' }[type];
  box.className = `auth-alert alert alert-${type}`;
  box.innerHTML = `${icon(ic)}<div>${html}</div>`;
  box.hidden = false;
}
function busy(btn, on, text) {
  btn.disabled = on;
  btn.setAttribute('aria-busy', on ? 'true' : 'false');
  const label = btn.querySelector('span');
  if (!btn.dataset.label) btn.dataset.label = label.textContent;
  label.textContent = on ? text : btn.dataset.label;
}

// ---------- log in ----------
function setUpLogin() {
  const form = $('[data-login-form]');
  const alert = $('[data-login-alert]');
  const btn = $('[data-login-btn]');
  const pass = form.password;

  // Keep ?next= on the sign-up links, so a new user also comes back
  if (next) {
    document.querySelectorAll('[data-register-link], [data-join]').forEach(a => {
      const u = new URL(a.href, location.origin);
      u.searchParams.set('next', next);
      a.href = u.pathname + u.search;
    });
  }

  // Show / hide password
  $('[data-eye]').addEventListener('click', e => {
    const b = e.currentTarget;
    const showing = pass.type === 'text';
    pass.type = showing ? 'password' : 'text';
    b.setAttribute('aria-pressed', String(!showing));
    b.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    b.querySelector('use').setAttribute('href', `/assets/icons.svg#${showing ? 'eye' : 'eye-off'}`);
    pass.focus();
  });

  // Caps Lock warning: a common reason for "wrong password"
  const caps = $('[data-caps]');
  const checkCaps = e => { if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock'); };
  pass.addEventListener('keydown', checkCaps);
  pass.addEventListener('keyup', checkCaps);
  pass.addEventListener('blur', () => { caps.hidden = true; });

  // Clear a field's error as soon as the user types again
  form.addEventListener('input', e => {
    const f = e.target.closest('[data-field]');
    if (f) setError(form, f.dataset.field, '');
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearErrors(form);
    alertBox(alert, null, '');
    const email = form.email.value.trim();
    const password = pass.value;

    let bad = false;
    if (!email) bad = setError(form, 'email', 'Enter your email');
    else if (!EMAIL_RE.test(email)) bad = setError(form, 'email', 'This email does not look right. Example: ali@gmail.com');
    if (!password) bad = setError(form, 'password', 'Enter your password');
    if (bad) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }

    busy(btn, true, 'Logging in…');
    try {
      await api('/api/auth/login', { method: 'POST', body: { email, password } });
      busy(btn, true, 'Opening…');
      location.assign(goTo());
    } catch (err) {
      busy(btn, false);
      handleLoginError(err, email);
    }
  });

  function handleLoginError(err, email) {
    const code = err instanceof ApiError ? err.code : '';
    if (code === 'VALIDATION_ERROR' && err.details && Object.keys(err.details).length) {
      for (const [f, msg] of Object.entries(err.details)) setError(form, f, Array.isArray(msg) ? msg[0] : msg);
      return;
    }
    if (code === 'INVALID_CREDENTIALS') {
      alertBox(alert, 'danger', `<b>Email or password is incorrect.</b> Check for spelling mistakes and Caps Lock. <a href="#forgot" data-show-forgot>Forgot your password?</a>`);
      pass.value = '';
      pass.focus();
      return;
    }
    if (code === 'EMAIL_NOT_VERIFIED') {
      alertBox(alert, 'warning', `<b>Please verify your email first.</b> We sent a link to ${esc(email)} when you signed up. Did not get it?
        <button type="button" class="auth-link-btn" data-resend>Send a new link</button>`);
      $('[data-resend]', alert).addEventListener('click', ev => resend(ev.currentTarget, email));
      return;
    }
    if (code === 'ACCOUNT_DISABLED') {
      alertBox(alert, 'danger', '<b>This account is suspended.</b> Please contact PakServe support.');
      return;
    }
    if (code === 'TOO_MANY_REQUESTS') {
      alertBox(alert, 'warning', '<b>Too many tries.</b> For your safety, please wait about 15 minutes and try again.');
      return;
    }
    alertBox(alert, 'danger', esc(err.message || 'Something went wrong. Please try again.'));
  }

  async function resend(b, email) {
    b.disabled = true;
    b.textContent = 'Sending…';
    try {
      await api('/api/auth/resend-verification', { method: 'POST', body: { email } });
      alertBox(alert, 'success', `<b>New link sent.</b> Check the inbox (and spam folder) of ${esc(email)}, then click the link.`);
    } catch (err) {
      b.disabled = false;
      b.textContent = 'Send a new link';
      toast(err.code === 'TOO_MANY_REQUESTS' ? 'Too many tries. Please wait a few minutes.' : err.message, 'danger');
    }
  }
}

// ---------- forgot password ----------
function setUpForgot() {
  const form = $('[data-forgot-form]');
  const alert = $('[data-forgot-alert]');
  const btn = $('[data-forgot-btn]');
  form.addEventListener('input', () => setError(form, 'email', ''));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearErrors(form);
    alertBox(alert, null, '');
    const email = form.email.value.trim();
    if (!email) { setError(form, 'email', 'Enter your email'); form.email.focus(); return; }
    if (!EMAIL_RE.test(email)) { setError(form, 'email', 'This email does not look right. Example: ali@gmail.com'); form.email.focus(); return; }

    busy(btn, true, 'Sending…');
    try {
      await api('/api/auth/forgot-password', { method: 'POST', body: { email } });
      // Same message for every email, so nobody can find out who has an account
      alertBox(alert, 'success', `<b>Check your email.</b> If ${esc(email)} has a PakServe account, we sent a link to choose a new password. The link works for a short time only.`);
      form.reset();
    } catch (err) {
      alertBox(alert, 'danger', esc(err.code === 'TOO_MANY_REQUESTS'
        ? 'Too many tries. Please wait a few minutes and try again.' : err.message));
    } finally {
      busy(btn, false);
    }
  });
}

// ---------- start ----------
function route(me) {
  if (me) return show('signed-in');
  if (location.hash === '#forgot') {
    $('[data-forgot-form]').email.value = $('[data-login-form]').email.value.trim();
    return show('forgot');
  }
  show('login');
}

async function start() {
  const me = await renderLayout();
  setUpLogin();
  setUpForgot();

  if (me) {
    const role = { consumer: 'customer', provider: 'provider', admin: 'admin' }[me.role] || me.role;
    $('[data-signed-in-text]').innerHTML = `You are logged in as <b>${esc(me.full_name)}</b> (${esc(role)} account).`;
    $('[data-continue]').href = goTo();
    $('[data-auth-logout]').addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* the page reload shows the result */ }
      location.reload();
    });
  }

  // Links between the panels (also inside error messages added later)
  document.addEventListener('click', e => {
    const f = e.target.closest('[data-show-forgot]');
    const l = e.target.closest('[data-show-login]');
    if (f) { e.preventDefault(); history.replaceState(null, '', location.pathname + location.search + '#forgot'); route(me); }
    if (l) { e.preventDefault(); history.replaceState(null, '', location.pathname + location.search); route(me); }
  });
  window.addEventListener('hashchange', () => route(me));

  route(me);
  if (params.get('reason') === 'expired' && !me) {
    alertBox($('[data-login-alert]'), 'info', 'Your session ended. Please log in again.');
  }
}

start();

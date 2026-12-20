// frontend/js/verify-email.js
// Opened from the link in the sign-up email: /verify-email.html?token=...
// It sends the token to the server once, then removes it from the
// address bar so it is not kept in the browser history.

import { api } from './api.js';
import { renderLayout } from './layout.js';
import { esc } from './ui.js';
import { EMAIL_RE, BAD_EMAIL, showPanel, setError, clearOnInput, alertBox, busy } from './auth-ui.js';

const $ = sel => document.querySelector(sel);

async function verify() {
  const token = new URLSearchParams(location.search).get('token') || '';
  history.replaceState(null, '', location.pathname);       // hide the token
  if (!/^[0-9a-f]{64}$/.test(token)) return showPanel('bad');
  try {
    await api('/api/auth/verify-email', { method: 'POST', body: { token } });
    showPanel('ok');
  } catch {
    showPanel('bad');
  }
}

function setUpResend() {
  const form = $('[data-resend-form]');
  const btn = $('[data-resend-btn]');
  const alert = $('[data-resend-alert]');
  clearOnInput(form);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    alertBox(alert, null, '');
    const email = form.email.value.trim();
    if (!email) { setError(form, 'email', 'Enter your email'); form.email.focus(); return; }
    if (!EMAIL_RE.test(email)) { setError(form, 'email', BAD_EMAIL); form.email.focus(); return; }
    busy(btn, true, 'Sending…');
    try {
      await api('/api/auth/resend-verification', { method: 'POST', body: { email } });
      alertBox(alert, 'success', `<b>Check your email.</b> If ${esc(email)} still needs verifying, we sent a new link.`);
      form.reset();
    } catch (err) {
      alertBox(alert, 'danger', esc(err.code === 'TOO_MANY_REQUESTS' ? 'Too many tries. Please wait a few minutes.' : err.message));
    } finally {
      busy(btn, false);
    }
  });
}

renderLayout();
setUpResend();
verify();

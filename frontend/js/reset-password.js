// frontend/js/reset-password.js
// Opened from the "reset your password" email: /reset-password.html?token=...
// The token is kept only in this page's memory and removed from the
// address bar, so it is not saved in the browser history.

import { api, ApiError } from './api.js';
import { renderLayout } from './layout.js';
import { esc } from './ui.js';
import {
  showPanel, setError, clearErrors, clearOnInput, showServerErrors, alertBox, busy,
  passwordEye, passwordProblem, wireRuleList
} from './auth-ui.js';

const $ = sel => document.querySelector(sel);
const token = new URLSearchParams(location.search).get('token') || '';
history.replaceState(null, '', location.pathname);        // hide the token

function setUpForm() {
  const form = $('[data-reset-form]');
  const alert = $('[data-reset-alert]');
  const btn = $('[data-reset-btn]');
  const pw = form.elements.password;
  const again = form.elements.confirm;
  clearOnInput(form);
  passwordEye($('[data-eye]'), pw);
  passwordEye($('[data-eye2]'), again);
  wireRuleList(pw, $('[data-rules]'));

  // "Passwords match" tick once both boxes are the same
  const match = $('[data-match]');
  const showMatch = () => { match.hidden = !(again.value && again.value === pw.value && !passwordProblem(pw.value)); };
  pw.addEventListener('input', showMatch);
  again.addEventListener('input', showMatch);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearErrors(form);
    alertBox(alert, null, '');
    const problem = passwordProblem(pw.value);
    if (problem) { setError(form, 'password', problem); pw.focus(); return; }
    if (!again.value) { setError(form, 'confirm', 'Type your new password again'); again.focus(); return; }
    if (again.value !== pw.value) { setError(form, 'confirm', 'The two passwords are not the same'); again.focus(); return; }

    busy(btn, true, 'Saving…');
    try {
      await api('/api/auth/reset-password', { method: 'POST', body: { token, password: pw.value } });
      form.reset();
      showPanel('ok');
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      if (code === 'INVALID_LINK') return showPanel('bad');
      if (code === 'VALIDATION_ERROR') {
        if (err.details && err.details.token) return showPanel('bad');
        if (showServerErrors(form, err.details)) return;
      }
      alertBox(alert, 'danger', esc(err.message || 'Something went wrong. Please try again.'));
    } finally {
      busy(btn, false);
    }
  });
}

renderLayout();
setUpForm();
showPanel(/^[0-9a-f]{64}$/.test(token) ? 'form' : 'bad');

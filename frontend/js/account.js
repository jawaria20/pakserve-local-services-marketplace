// frontend/js/account.js
// "My account" for every role (FR-AUTH-08): name, mobile and city,
// and changing the password while logged in.

import { renderLayout } from './layout.js';
import { api } from './api.js';
import { esc, toast } from './ui.js';
import { setError, clearErrors, clearOnInput, showServerErrors, alertBox, busy, passwordEye, passwordProblem, wireRuleList } from './auth-ui.js';

const $ = (s) => document.querySelector(s);
const PHONE_RE = /^03[0-9]{9}$/;

// "0300-1234567", "+92 300 1234567" -> "03001234567"
function cleanPhone(v) {
  let d = String(v).replace(/\D/g, '');
  if (d.startsWith('0092')) d = '0' + d.slice(4);
  else if (d.startsWith('92') && d.length === 12) d = '0' + d.slice(2);
  return d;
}

async function start() {
  const me = await renderLayout();
  if (!me) { location.replace(`/login.html?next=${encodeURIComponent('/account.html')}`); return; }

  const [full, cities] = await Promise.all([api('/api/auth/me'), api('/api/cities')]);
  $('[data-hello]').textContent = `My account · ${full.full_name.split(/\s+/)[0]}`;

  // ----- details -----
  const form = $('[data-details-form]');
  const city = form.city;
  const list = cities.includes(full.city) ? cities : [full.city, ...cities];
  city.innerHTML = list.map(c => `<option value="${esc(c)}"${c === full.city ? ' selected' : ''}>${esc(c)}</option>`).join('');
  form.full_name.value = full.full_name;
  form.phone.value = full.phone || '';
  $('#ac-email').value = full.email;
  clearOnInput(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    alertBox($('[data-details-alert]'), null);
    const body = { full_name: form.full_name.value.trim(), phone: cleanPhone(form.phone.value), city: city.value };
    let bad = false;
    if (body.full_name.length < 3) bad = setError(form, 'full_name', 'Write your full name (at least 3 letters)');
    if (!PHONE_RE.test(body.phone)) bad = setError(form, 'phone', 'Mobile must look like 03001234567');
    if (bad) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }
    const btn = $('[data-details-save]');
    busy(btn, true, 'Saving…');
    try {
      const saved = await api('/api/auth/me', { method: 'PATCH', body });
      form.phone.value = saved.phone;
      toast('Your details are saved.');
      alertBox($('[data-details-alert]'), 'success', 'Your details are saved.');
      document.querySelectorAll('.user-panel-head strong').forEach(n => { n.textContent = saved.full_name; });
    } catch (err) {
      if (!showServerErrors(form, err.details)) alertBox($('[data-details-alert]'), 'danger', esc(err.message));
    } finally { busy(btn, false); }
  });

  // ----- password -----
  const pf = $('[data-pass-form]');
  passwordEye(pf.querySelector('[data-eye="current"]'), pf.current_password);
  passwordEye(pf.querySelector('[data-eye="new"]'), pf.new_password);
  wireRuleList(pf.new_password, pf.querySelector('[data-rules]'));
  clearOnInput(pf);

  pf.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(pf);
    alertBox($('[data-pass-alert]'), null);
    const cur = pf.current_password.value;
    const next = pf.new_password.value;
    let bad = false;
    if (!cur) bad = setError(pf, 'current_password', 'Enter your current password');
    const problem = passwordProblem(next);
    if (problem) bad = setError(pf, 'new_password', problem);
    else if (next === cur) bad = setError(pf, 'new_password', 'Choose a password different from the current one');
    if (bad) { pf.querySelector('[aria-invalid="true"]')?.focus(); return; }
    const btn = $('[data-pass-save]');
    busy(btn, true, 'Changing…');
    try {
      await api('/api/auth/change-password', { method: 'POST', body: { current_password: cur, new_password: next } });
      pf.reset();
      wireRuleList(pf.new_password, pf.querySelector('[data-rules]'));
      alertBox($('[data-pass-alert]'), 'success', 'Password changed. Other devices have been logged out.');
      toast('Password changed.');
    } catch (err) {
      if (!showServerErrors(pf, err.details)) alertBox($('[data-pass-alert]'), 'danger', esc(err.message));
    } finally { busy(btn, false); }
  });
}

start();

// frontend/js/register.js
// Sign up page.
//   Step 1: who are you? (customer or provider)
//   Step 2: the form (providers also give CNIC, experience and a short about)
//   Done:   "check your email" with a resend button
// The step-by-step provider profile (photo, services, hours, shop...)
// comes after the first log in, because it needs a logged-in account.

import { api, ApiError } from './api.js';
import { renderLayout } from './layout.js';
import { esc, icon, toast } from './ui.js';
import {
  EMAIL_RE, BAD_EMAIL, safeNext, showPanel, setError, clearErrors, clearOnInput,
  showServerErrors, alertBox, busy, passwordEye, passwordProblem, wireRuleList
} from './auth-ui.js';

const $ = (sel, root = document) => root.querySelector(sel);
const params = new URLSearchParams(location.search);
const next = safeNext(params.get('next'));
let role = ['consumer', 'provider'].includes(params.get('role')) ? params.get('role') : null;
let doneEmail = '';

// ---------- left panel text for each role ----------
const SIDE = {
  consumer: {
    urdu: 'قابلِ بھروسہ کاریگر', kicker: 'For customers',
    title: 'Trusted local help, <em>one tap away.</em>',
    text: 'Find approved electricians, plumbers, AC technicians, tutors and more in your city.',
    points: [
      ['shield-check', 'Approved providers', 'Every profile is checked by our team'],
      ['wallet', 'Pay after the job', 'No online payment, pay the provider directly'],
      ['star-solid', 'Real reviews', 'Only customers with a completed booking can review']
    ]
  },
  provider: {
    urdu: 'اپنا کام بڑھائیں', kicker: 'For providers',
    title: 'More customers for <em>your skills.</em>',
    text: 'Join free, show your work and prices, and get booking requests from people in your city.',
    points: [
      ['calendar-check', 'Booking requests', 'Customers send requests, you accept the ones you want'],
      ['wallet', 'Customers pay you', 'Directly, after the job. No commission'],
      ['award', 'Build your name', 'Reviews and completed jobs show on your profile']
    ]
  }
};
function paintSide(r) {
  const s = SIDE[r || 'consumer'];
  $('[data-side-urdu]').textContent = s.urdu;
  $('[data-side-kicker]').textContent = s.kicker;
  $('[data-side-title]').innerHTML = s.title;
  $('[data-side-text]').textContent = s.text;
  $('[data-side-points]').innerHTML = s.points.map(([ic, b, t]) =>
    `<li><span class="auth-point-icon">${icon(ic)}</span><span><b>${esc(b)}</b>${esc(t)}</span></li>`).join('');
}

// ---------- step 1 / step 2 ----------
function goChoose() {
  role = null;
  history.replaceState(null, '', urlWith(null));
  paintSide('consumer');
  showPanel('choose');
}
function goForm(r) {
  role = r;
  history.replaceState(null, '', urlWith(r));
  paintSide(r);
  const isProvider = r === 'provider';
  $('[data-role-chip]').innerHTML = isProvider
    ? `${icon('briefcase')}I offer a service`
    : `${icon('user')}I need a service`;
  $('[data-role-chip]').classList.toggle('gold', isProvider);
  $('[data-form-title]').textContent = isProvider ? 'Join as a provider' : 'Sign up as a customer';
  $('[data-form-sub]').textContent = isProvider
    ? 'Step 1 of 2: your account. Next you set up your profile (photo, services, prices, timings).'
    : 'It takes one minute.';
  const pf = $('[data-provider-fields]');
  pf.hidden = !isProvider;
  pf.disabled = !isProvider;               // hidden boxes are not sent
  showPanel('form');
}
function urlWith(r) {
  const p = new URLSearchParams(location.search);
  if (r) p.set('role', r); else p.delete('role');
  const q = p.toString();
  return location.pathname + (q ? `?${q}` : '');
}

// ---------- typing helpers ----------
// Phone: keep digits only; +92 3xx… or 0092 3xx… becomes 03xx…
export function cleanPhone(v) {
  let d = String(v).replace(/\D/g, '');
  if (d.startsWith('00923')) d = `0${d.slice(4)}`;             // 0092 3xx…
  if (d.startsWith('923')) d = `0${d.slice(2)}`;          // +92 3xx…
  return d.slice(0, 11);
}
// CNIC: add the dashes as the user types (12345-1234567-1)
export function formatCnic(v) {
  const d = String(v).replace(/\D/g, '').slice(0, 13);
  if (d.length <= 5) return d;
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
}

// ---------- the form ----------
function check(form) {
  const v = name => (form.elements[name]?.value || '').trim();
  const errors = {};
  const name = v('full_name');
  if (name.length < 3) errors.full_name = name ? 'Name must be at least 3 letters' : 'Enter your full name';
  if (!/^03[0-9]{9}$/.test(v('phone'))) errors.phone = v('phone') ? 'Mobile number must be 11 digits and start with 03' : 'Enter your mobile number';
  if (!v('city')) errors.city = 'Choose your city';
  const email = v('email');
  if (!email) errors.email = 'Enter your email';
  else if (!EMAIL_RE.test(email)) errors.email = BAD_EMAIL;
  const pw = form.elements.password.value;
  const pwErr = passwordProblem(pw);
  if (pwErr) errors.password = pwErr;
  if (role === 'provider') {
    if (!/^[0-9]{5}-[0-9]{7}-[0-9]$/.test(v('cnic'))) errors.cnic = v('cnic') ? 'CNIC must have 13 digits, like 31202-1234567-1' : 'Enter your CNIC number';
    const exp = v('experience_years');
    if (exp === '') errors.experience_years = 'How many years have you done this work?';
    else if (!/^\d+$/.test(exp) || Number(exp) > 60) errors.experience_years = 'Enter a whole number from 0 to 60';
  }
  return errors;
}

function setUpForm() {
  const form = $('[data-register-form]');
  const alert = $('[data-form-alert]');
  const btn = $('[data-register-btn]');
  clearOnInput(form);
  passwordEye($('[data-eye]', form), form.elements.password);
  wireRuleList(form.elements.password, $('[data-rules]'));

  const phone = form.elements.phone;
  phone.addEventListener('input', () => { phone.value = cleanPhone(phone.value); });
  const cnic = form.elements.cnic;
  cnic.addEventListener('input', () => { cnic.value = formatCnic(cnic.value); });
  const about = form.elements.description;
  about.addEventListener('input', () => { $('[data-about-count]').textContent = about.value.length; });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearErrors(form);
    alertBox(alert, null, '');
    const errors = check(form);
    if (Object.keys(errors).length) {
      showServerErrors(form, errors);
      return;
    }
    const v = name => form.elements[name].value.trim();
    const body = {
      full_name: v('full_name'), phone: v('phone'), city: v('city'),
      email: v('email'), password: form.elements.password.value
    };
    if (role === 'provider') {
      body.cnic = v('cnic');
      body.experience_years = Number(v('experience_years'));
      if (v('description')) body.description = v('description');
    }

    busy(btn, true, 'Creating your account…');
    try {
      await api(`/api/auth/register/${role}`, { method: 'POST', body });
      doneEmail = body.email;
      showDone(body.email, body.full_name);
      form.reset();
      $('[data-about-count]').textContent = '0';
    } catch (err) {
      handleError(err, form, alert);
    } finally {
      busy(btn, false);
    }
  });
}

function handleError(err, form, alert) {
  const code = err instanceof ApiError ? err.code : '';
  if (code === 'EMAIL_TAKEN') {
    setError(form, 'email', 'This email is already registered');
    const login = `/login.html${next ? `?next=${encodeURIComponent(next)}` : ''}`;
    alertBox(alert, 'warning', `<b>You already have an account with this email.</b> <a href="${esc(login)}">Log in instead</a> or <a href="/login.html#forgot">reset your password</a>.`);
    form.elements.email.focus();
    return;
  }
  if (code === 'CNIC_TAKEN') {
    setError(form, 'cnic', 'This CNIC is already registered');
    alertBox(alert, 'warning', '<b>This CNIC already has a provider account.</b> Log in to that account, or contact PakServe support if this is a mistake.');
    form.elements.cnic.focus();
    return;
  }
  if (code === 'VALIDATION_ERROR' && showServerErrors(form, err.details)) return;
  if (code === 'TOO_MANY_REQUESTS') {
    alertBox(alert, 'warning', '<b>Too many tries.</b> Please wait a few minutes and try again.');
    return;
  }
  alertBox(alert, 'danger', esc(err.message || 'Something went wrong. Please try again.'));
}

// ---------- done ----------
function showDone(email, name) {
  const first = String(name).split(/\s+/)[0];
  $('[data-done-text]').innerHTML = `Thank you, ${esc(first)}! We sent a link to <b>${esc(email)}</b>. Click it to confirm your email.`;
  const steps = role === 'provider'
    ? ['Open the email from PakServe (also check spam)', 'Click <b>Verify my email</b>', 'Log in and complete your profile: photo, services, prices and timings', 'Our team checks your profile. Once approved, customers can book you']
    : ['Open the email from PakServe (also check spam)', 'Click <b>Verify my email</b>', 'Log in and book a service'];
  $('[data-done-steps]').innerHTML = steps.map(s => `<li>${s}</li>`).join('');
  alertBox($('[data-done-alert]'), null, '');
  showPanel('done');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setUpResend() {
  const btn = $('[data-resend]');
  btn.addEventListener('click', async () => {
    if (!doneEmail) return;
    busy(btn, true, 'Sending…');
    try {
      await api('/api/auth/resend-verification', { method: 'POST', body: { email: doneEmail } });
      alertBox($('[data-done-alert]'), 'success', `<b>Sent again.</b> Check the inbox and spam folder of ${esc(doneEmail)}.`);
    } catch (err) {
      toast(err.code === 'TOO_MANY_REQUESTS' ? 'Too many tries. Please wait a few minutes.' : err.message, 'danger');
    } finally {
      busy(btn, false);
    }
  });
}

// ---------- start ----------
async function loadCities() {
  const select = $('#reg-city');
  try {
    const cities = await api('/api/cities');
    select.insertAdjacentHTML('beforeend', cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
  } catch {
    toast('Could not load the city list. Please refresh the page.', 'danger');
  }
}

async function start() {
  const [me] = await Promise.all([renderLayout(), loadCities()]);

  if (next) {
    document.querySelectorAll('[data-login-link]').forEach(a => { a.href = `/login.html?next=${encodeURIComponent(next)}`; });
  }

  if (me) {
    const label = { consumer: 'customer', provider: 'provider', admin: 'admin' }[me.role] || me.role;
    $('[data-signed-in-text]').innerHTML = `You are logged in as <b>${esc(me.full_name)}</b> (${esc(label)} account).`;
    $('[data-auth-logout]').addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* reload shows the result */ }
      location.reload();
    });
    paintSide(role);
    showPanel('signed-in');
    return;
  }

  setUpForm();
  setUpResend();
  document.querySelectorAll('[data-pick-role]').forEach(b => b.addEventListener('click', () => goForm(b.dataset.pickRole)));
  $('[data-change-role]').addEventListener('click', goChoose);

  if (role) goForm(role); else goChoose();
}

start();

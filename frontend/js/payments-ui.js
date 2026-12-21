// frontend/js/payments-ui.js
// Payment parts of the booking cards (Module 14), used by the customer
// and provider dashboards.
//   provider: "Ask for payment" (after starting work) -> "Cash received"
//   customer: "Pay online" (JazzCash / Easypaisa) or pay cash
// Online payment runs in TEST MODE (sandbox) until PakServe connects a
// real merchant account; the screens say so clearly.

import { api } from './api.js';
import { esc, icon, rupees } from './ui.js';
import { formatWhen } from './dash-common.js';

const METHOD = { jazzcash: 'JazzCash', easypaisa: 'Easypaisa', cash: 'Cash' };
const PAYABLE = ['in_progress', 'completed'];

function paidLine(p, who) {
  return `<div class="py-box py-paid">
    <span class="py-icon">${icon('check-circle')}</span>
    <div><b>Paid ${esc(rupees(p.amount))}</b>
      <small>${esc(METHOD[p.method] || p.method)}${p.ref ? ` · ref ${esc(p.ref)}` : ''} · ${esc(formatWhen(p.paid_at))}${p.is_test ? ' · <span class="py-test">test mode</span>' : ''}</small>
      ${who === 'provider' && p.method !== 'cash' && p.platform_fee ? `<small>PakServe fee ${esc(rupees(p.platform_fee))} · you receive ${esc(rupees(p.amount - p.platform_fee))}</small>` : ''}
    </div></div>`;
}

export function consumerPayment(b) {
  const p = b.payment;
  if (!p) return PAYABLE.includes(b.status)
    ? `<p class="db-note">${icon('wallet')}The provider will ask for the final amount here. You can then pay online or in cash.</p>` : '';
  if (p.status === 'paid') return paidLine(p, 'consumer');
  return `<div class="py-box py-due">
    <span class="py-icon">${icon('wallet')}</span>
    <div><b>Please pay ${esc(rupees(p.amount))}</b>
      <small>Pay online with JazzCash or Easypaisa, or give cash to ${esc(b.provider.name)}. They will mark cash as received.</small></div>
    <button type="button" class="btn btn-gold" data-pay-btn>${icon('lock')}Pay online</button>
  </div>`;
}

export function providerPayment(b) {
  const p = b.payment;
  if (!PAYABLE.includes(b.status) && !p) return '';
  if (p && p.status === 'paid') return paidLine(p, 'provider');
  if (!p) return `<div class="py-box">
    <span class="py-icon">${icon('wallet')}</span>
    <div><b>Payment</b><small>Ask the customer for the final agreed amount. They can pay online or in cash.</small></div>
    <button type="button" class="btn btn-outline" data-pay-ask>${icon('wallet')}Ask for payment</button></div>`;
  return `<div class="py-box py-due">
    <span class="py-icon">${icon('clock')}</span>
    <div><b>Waiting for ${esc(rupees(p.amount))}</b><small>Asked ${esc(formatWhen(p.requested_at))}. If the customer pays you in cash, mark it here.</small></div>
    <span class="py-btns">
      <button type="button" class="btn btn-primary" data-pay-cash>${icon('check')}Cash received</button>
      <button type="button" class="btn btn-ghost" data-pay-ask>Change amount</button>
      <button type="button" class="btn btn-ghost db-danger-text" data-pay-withdraw>Withdraw</button>
    </span></div>`;
}

// Provider: how much? (prefilled with the customer's budget or the usual price)
export function askAmount(b) {
  return new Promise(resolve => {
    const start = b.payment ? b.payment.amount : (b.budget || b.listing.price_min || '');
    const dlg = document.createElement('dialog');
    dlg.className = 'db-dialog';
    dlg.innerHTML = `<form method="dialog" class="db-dialog-form" novalidate>
      <h2>Ask for payment</h2>
      <p>${esc(b.listing.title)} · booking #${b.booking_id}. Write the final amount you agreed with ${esc(b.consumer.name)}.</p>
      <label class="field"><span>Amount (Rs)</span>
        <input class="input" name="amount" type="number" inputmode="numeric" min="100" max="500000" step="1" value="${esc(String(start))}" required>
        <small class="field-error" data-err></small></label>
      <p class="db-small">Usual price ${esc(rupees(b.listing.price_min))} – ${esc(rupees(b.listing.price_max))}${b.budget ? ` · customer's budget ${esc(rupees(b.budget))}` : ''}</p>
      <div class="db-dialog-btns"><button type="button" class="btn btn-ghost" data-close>Go back</button>
        <button type="submit" class="btn btn-primary">Send request</button></div></form>`;
    document.body.append(dlg);
    const f = dlg.querySelector('form');
    let out = null;
    dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    f.addEventListener('submit', e => {
      const n = Math.round(Number(f.amount.value));
      if (!(n >= 100 && n <= 500000)) {
        e.preventDefault();
        dlg.querySelector('[data-err]').innerHTML = `${icon('alert', 'icon-sm')}Amount must be from Rs 100 to Rs 500,000`;
        f.amount.focus(); return;
      }
      out = n;
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    dlg.showModal(); f.amount.select();
  });
}

// Customer: the checkout window. Returns the receipt, or null.
export function payDialog(b) {
  return new Promise(resolve => {
    const p = b.payment;
    const dlg = document.createElement('dialog');
    dlg.className = 'db-dialog py-dialog';
    dlg.innerHTML = `<form method="dialog" class="db-dialog-form" novalidate>
      <p class="py-testbar">${icon('info')}TEST MODE · no real money moves. Use code <b>123456</b>.</p>
      <h2>Pay ${esc(rupees(p.amount))}</h2>
      <p>${esc(b.listing.title)} · ${esc(b.provider.name)} · booking #${b.booking_id}</p>
      <fieldset class="py-methods"><legend>Choose your wallet</legend>
        <label><input type="radio" name="method" value="jazzcash" checked><span><b>JazzCash</b><small>Mobile account</small></span></label>
        <label><input type="radio" name="method" value="easypaisa"><span><b>Easypaisa</b><small>Mobile account</small></span></label>
      </fieldset>
      <label class="field" data-f="wallet"><span>Wallet mobile number</span>
        <input class="input" name="wallet" type="tel" inputmode="numeric" maxlength="20" placeholder="03001234567" required>
        <small class="field-error" data-err></small></label>
      <div class="py-otp" data-otp hidden>
        <label class="field" data-f="otp"><span>6-digit code sent to your wallet</span>
          <input class="input" name="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456">
          <small class="field-error" data-err></small></label>
      </div>
      <small class="field-error" data-err-main></small>
      <div class="db-dialog-btns"><button type="button" class="btn btn-ghost" data-close>Go back</button>
        <button type="submit" class="btn btn-gold" data-go><span>Send code</span></button></div>
      <p class="db-small">${icon('lock', 'icon-sm')}PakServe never sees your wallet PIN. Only the last 4 digits of the number are kept on the receipt.</p>
    </form>`;
    document.body.append(dlg);
    const f = dlg.querySelector('form');
    const go = dlg.querySelector('[data-go]');
    const err = (name, msg) => {
      const box = name ? dlg.querySelector(`[data-f="${name}"] [data-err]`) : dlg.querySelector('[data-err-main]');
      box.innerHTML = msg ? `${icon('alert', 'icon-sm')}${esc(msg)}` : '';
    };
    const clean = v => { let d = v.replace(/\D/g, ''); if (d.startsWith('92') && d.length === 12) d = '0' + d.slice(2); return d; };
    let step = 'wallet', receipt = null;
    dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    f.addEventListener('input', e => { const fld = e.target.closest('[data-f]'); if (fld) err(fld.dataset.f, ''); err(null, ''); });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const wallet = clean(f.wallet.value);
      if (!/^03\d{9}$/.test(wallet)) { err('wallet', 'Wallet number must look like 03001234567'); f.wallet.focus(); return; }
      if (step === 'wallet') {
        step = 'otp';
        dlg.querySelector('[data-otp]').hidden = false;
        go.querySelector('span').textContent = `Pay ${rupees(p.amount)}`;
        f.otp.focus(); return;
      }
      const otp = f.otp.value.trim();
      if (!/^\d{6}$/.test(otp)) { err('otp', 'Enter the 6-digit code'); f.otp.focus(); return; }
      go.disabled = true; go.querySelector('span').textContent = 'Paying…';
      try {
        const r = await api(`/api/bookings/${b.booking_id}/pay`, { method: 'POST', body: { method: f.method.value, wallet, otp } });
        receipt = r.receipt;
        dlg.close();
      } catch (er) {
        go.disabled = false; go.querySelector('span').textContent = `Pay ${rupees(p.amount)}`;
        if (er.details && Object.keys(er.details).length) for (const [k, m] of Object.entries(er.details)) err(k === 'method' ? null : k, m);
        else err(null, er.message);
      }
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(receipt); });
    dlg.showModal(); f.wallet.focus();
  });
}

// backend/src/utils/payment-gateway.js
// The one place that talks to a payment company (JazzCash / Easypaisa).
//
// PAYMENT_MODE in backend/.env:
//   sandbox  test mode: no real money moves. The wallet "sends" the test
//            code 123456; a wallet number ending in 0000 is declined,
//            so failure can be tested too.
//   off      online payment is switched off (cash only).
// Default: sandbox while developing, off on the live server, until a
// real merchant account is connected. A real adapter (merchant ID,
// password and hash key, kept only in .env) replaces charge() later.

const crypto = require('crypto');
const AppError = require('./AppError');

const SANDBOX_CODE = '123456';
const NAMES = { jazzcash: 'JazzCash', easypaisa: 'Easypaisa' };

function mode() {
  const m = process.env.PAYMENT_MODE || (process.env.NODE_ENV === 'production' ? 'off' : 'sandbox');
  // Test payments must never be possible on the public site
  if (m === 'sandbox' && process.env.NODE_ENV === 'production') return 'off';
  return m;
}

function feePercent() {
  const n = Number(process.env.PLATFORM_FEE_PERCENT ?? 10);
  return Number.isFinite(n) && n >= 0 && n <= 30 ? n : 10;
}

// Returns { ref, isTest } or throws a clear error. Never logs the code.
async function charge({ method, wallet, otp, amount }) {
  const m = mode();
  if (m !== 'sandbox') {
    throw new AppError(503, 'PAYMENT_OFF', 'Online payment is not available yet. Please pay the provider in cash.');
  }
  if (otp !== SANDBOX_CODE) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { otp: 'The code is not correct' });
  }
  if (wallet.endsWith('0000')) {
    throw new AppError(402, 'PAYMENT_DECLINED', `${NAMES[method]} declined the payment (not enough balance). No money was taken.`);
  }
  if (!(amount > 0)) throw new AppError(400, 'VALIDATION_ERROR', 'Amount is not valid.');
  const prefix = method === 'jazzcash' ? 'SBX-JC-' : 'SBX-EP-';
  return { ref: prefix + crypto.randomBytes(6).toString('hex').toUpperCase(), isTest: true };
}

module.exports = { charge, mode, feePercent, NAMES };

// backend/src/services/payment.service.js
// Payments (migration 004). One payment record per booking.
//
//   provider asks for the amount (work started or done)  -> requested
//   customer pays online (JazzCash / Easypaisa)           -> paid
//   or the provider confirms the cash he received         -> paid (cash)
//   provider withdraws the request                        -> cancelled
//
// Every change is a conditional UPDATE on the old status, so a double
// click (or two devices) can never pay twice.

const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { notifyUser } = require('../utils/notify');
const gateway = require('../utils/payment-gateway');

const rs = (n) => `Rs ${Number(n).toLocaleString('en-PK')}`;
const PAYABLE_BOOKING = ['in_progress', 'completed'];

async function inTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// The booking with its payment, locked, if it belongs to this person
async function lockBooking(conn, bookingId, ownerSql, ownerId, lock = true) {
  const [rows] = await conn.query(
    `SELECT b.booking_id, b.status, b.consumer_id, pp.user_id AS provider_user_id, sl.title,
            p.payment_id, p.status AS pay_status, p.amount
     FROM bookings b
     JOIN provider_profiles pp ON pp.provider_id = b.provider_id
     JOIN service_listings sl ON sl.listing_id = b.listing_id
     LEFT JOIN payments p ON p.booking_id = b.booking_id
     WHERE b.booking_id = ? AND ${ownerSql}${lock ? ' FOR UPDATE' : ''}`, [bookingId, ownerId]);
  if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Booking not found.');
  return rows[0];
}

// --- Provider -----------------------------------------------------------------

async function request(providerId, bookingId, amount) {
  return inTransaction(async (conn) => {
    const b = await lockBooking(conn, bookingId, 'b.provider_id = ?', providerId);
    if (!PAYABLE_BOOKING.includes(b.status)) {
      throw new AppError(409, 'INVALID_STATUS', 'Ask for payment after you start the work.');
    }
    if (b.pay_status === 'paid') throw new AppError(409, 'ALREADY_PAID', 'This booking is already paid.');
    if (b.payment_id) {
      await conn.query("UPDATE payments SET amount = ?, status = 'requested', requested_at = NOW() WHERE payment_id = ? AND status <> 'paid'", [amount, b.payment_id]);
    } else {
      await conn.query('INSERT INTO payments (booking_id, amount) VALUES (?, ?)', [bookingId, amount]);
    }
    await notifyUser(conn, { userId: b.consumer_id, type: 'payment', bookingId,
      message: `Please pay ${rs(amount)} for "${b.title}" (booking #${bookingId}). Pay online or in cash.`.slice(0, 255) });
  });
}

async function cancelRequest(providerId, bookingId) {
  return inTransaction(async (conn) => {
    const b = await lockBooking(conn, bookingId, 'b.provider_id = ?', providerId);
    const [r] = await conn.query("UPDATE payments SET status = 'cancelled' WHERE booking_id = ? AND status = 'requested'", [bookingId]);
    if (!r.affectedRows) throw new AppError(409, 'INVALID_STATUS', b.pay_status === 'paid' ? 'This booking is already paid.' : 'There is no open payment request.');
  });
}

async function confirmCash(providerId, bookingId) {
  return inTransaction(async (conn) => {
    const b = await lockBooking(conn, bookingId, 'b.provider_id = ?', providerId);
    const [r] = await conn.query(
      "UPDATE payments SET status = 'paid', method = 'cash', platform_fee = 0, paid_at = NOW() WHERE booking_id = ? AND status = 'requested'", [bookingId]);
    if (!r.affectedRows) throw new AppError(409, 'INVALID_STATUS', b.pay_status === 'paid' ? 'This booking is already paid.' : 'Ask for payment first.');
    await notifyUser(conn, { userId: b.consumer_id, type: 'payment', bookingId,
      message: `${rs(b.amount)} cash received for booking #${bookingId}. Thank you!` });
  });
}

// --- Customer -----------------------------------------------------------------

async function payOnline(consumerId, bookingId, { method, wallet, otp }) {
  // 1. Read (no lock held while "the gateway" works; step 3 re-checks)
  const b = await lockBooking(pool, bookingId, 'b.consumer_id = ?', consumerId, false);
  if (b.pay_status === 'paid') throw new AppError(409, 'ALREADY_PAID', 'This booking is already paid.');
  if (b.pay_status !== 'requested' || !PAYABLE_BOOKING.includes(b.status)) {
    throw new AppError(409, 'INVALID_STATUS', 'The provider has not asked for payment yet.');
  }
  const amount = Number(b.amount);

  // 2. Charge (sandbox: checks the test code; nothing real moves)
  const { ref, isTest } = await gateway.charge({ method, wallet, otp, amount });

  // 3. Record it, only if still unpaid with the same amount
  const fee = Math.round(amount * gateway.feePercent()) / 100;
  return inTransaction(async (c) => {
    const [r] = await c.query(
      `UPDATE payments SET status = 'paid', method = ?, platform_fee = ?, is_test = ?, gateway_ref = ?, wallet_last4 = ?, paid_at = NOW()
       WHERE booking_id = ? AND status = 'requested' AND amount = ?`,
      [method, fee, isTest, ref, wallet.slice(-4), bookingId, amount]);
    if (!r.affectedRows) {
      // Paid from another device a moment ago, or the amount changed: the sandbox charge is void
      throw new AppError(409, 'INVALID_STATUS', 'This payment changed while you were paying. Please refresh and check.');
    }
    await notifyUser(c, { userId: b.provider_user_id, type: 'payment', bookingId,
      message: `Booking #${bookingId} paid online: ${rs(amount)} by ${gateway.NAMES[method]}${isTest ? ' (test mode)' : ''}.` });
    return { ref, amount, platform_fee: fee, is_test: isTest };
  });
}

// --- Admin ---------------------------------------------------------------------

async function listAll({ status, page = 1, limit = 20 }) {
  const where = status ? 'p.status = ?' : '1 = 1';
  const params = status ? [status] : [];
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM payments p WHERE ${where}`, params);
  const [rows] = await pool.query(
    `SELECT p.payment_id, p.booking_id, p.amount, p.status, p.method, p.platform_fee, p.is_test, p.gateway_ref,
            p.requested_at, p.paid_at, sl.title, cu.full_name AS consumer_name, pu.full_name AS provider_name
     FROM payments p
     JOIN bookings b ON b.booking_id = p.booking_id
     JOIN service_listings sl ON sl.listing_id = b.listing_id
     JOIN users cu ON cu.user_id = b.consumer_id
     JOIN provider_profiles pp ON pp.provider_id = b.provider_id
     JOIN users pu ON pu.user_id = pp.user_id
     WHERE ${where} ORDER BY COALESCE(p.paid_at, p.requested_at) DESC, p.payment_id DESC LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]);
  const [[sum]] = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN status = 'paid' THEN amount END), 0) AS paid_total,
            COALESCE(SUM(CASE WHEN status = 'paid' AND method <> 'cash' THEN amount END), 0) AS online_total,
            COALESCE(SUM(CASE WHEN status = 'paid' AND method = 'cash' THEN amount END), 0) AS cash_total,
            COALESCE(SUM(CASE WHEN status = 'paid' THEN platform_fee END), 0) AS fees_total,
            COALESCE(SUM(CASE WHEN status = 'requested' THEN amount END), 0) AS waiting_total,
            COUNT(CASE WHEN status = 'paid' AND is_test THEN 1 END) AS test_payments
     FROM payments`);
  const num = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v)]));
  return {
    results: rows.map(r => ({ ...r, amount: Number(r.amount), platform_fee: Number(r.platform_fee), is_test: Boolean(r.is_test) })),
    totals: num(sum), mode: gateway.mode(), fee_percent: gateway.feePercent(),
    total, page, limit, pages: Math.ceil(total / limit)
  };
}

module.exports = { request, cancelRequest, confirmCash, payOnline, listAll };

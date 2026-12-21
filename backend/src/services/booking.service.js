// backend/src/services/booking.service.js
// Bookings: a consumer requests a service, the provider accepts, does
// the work and marks it completed. Either side may cancel by the rules.
//
//   pending ──accept──▶ accepted ──start──▶ in_progress ──complete──▶ completed
//      │                   │                                  ▲
//      │                   └──────────────complete────────────┘
//      ├─ consumer cancels (reason optional)   ─▶ cancelled
//      └─ provider declines (reason required)  ─▶ cancelled
//   accepted: consumer may cancel; provider may cancel with a reason.
//   in_progress / completed / cancelled: no cancelling.
//
// Each change is ONE UPDATE that only matches the allowed old status,
// so two clicks at the same moment cannot both succeed.
// Payment (Module 14, payment.service.js): once work has started the
// provider asks for the amount; the customer pays online or in cash.

const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { notifyUser } = require('../utils/notify');

const OPEN = ['pending', 'accepted', 'in_progress'];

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

// One query used by every "show booking" path. Phone numbers of the
// other side appear only once the provider has accepted.
const BOOKING_SELECT = `
  SELECT b.booking_id, b.status, b.preferred_datetime, b.service_address, b.job_description, b.budget,
         b.cancelled_by, b.cancel_reason, b.created_at, b.updated_at,
         sl.listing_id, sl.title AS listing_title, sl.price_min, sl.price_max, c.name AS category_name,
         pp.provider_id, pu.full_name AS provider_name, pu.phone AS provider_phone,
         cu.user_id AS consumer_id, cu.full_name AS consumer_name, cu.phone AS consumer_phone,
         r.review_id, r.rating AS review_rating,
         pay.amount AS pay_amount, pay.status AS pay_status, pay.method AS pay_method, pay.platform_fee AS pay_fee,
         pay.is_test AS pay_test, pay.gateway_ref AS pay_ref, pay.paid_at AS pay_paid_at, pay.requested_at AS pay_requested_at
  FROM bookings b
  JOIN service_listings sl ON sl.listing_id = b.listing_id
  JOIN categories c ON c.category_id = sl.category_id
  JOIN provider_profiles pp ON pp.provider_id = b.provider_id
  JOIN users pu ON pu.user_id = pp.user_id
  JOIN users cu ON cu.user_id = b.consumer_id
  LEFT JOIN reviews r ON r.booking_id = b.booking_id
  LEFT JOIN payments pay ON pay.booking_id = b.booking_id`;

function shape(row) {
  const contactShared = ['accepted', 'in_progress', 'completed'].includes(row.status);
  return {
    booking_id: row.booking_id,
    status: row.status,
    preferred_datetime: row.preferred_datetime,
    service_address: row.service_address,
    job_description: row.job_description,
    budget: row.budget === null ? null : Number(row.budget),
    cancelled_by: row.cancelled_by,
    cancel_reason: row.cancel_reason,
    created_at: row.created_at,
    updated_at: row.updated_at,
    listing: { listing_id: row.listing_id, title: row.listing_title, category: row.category_name,
               price_min: Number(row.price_min), price_max: Number(row.price_max) },
    provider: { provider_id: row.provider_id, name: row.provider_name, phone: contactShared ? row.provider_phone : null },
    consumer: { name: row.consumer_name, phone: contactShared ? row.consumer_phone : null },
    review: row.review_id ? { review_id: row.review_id, rating: row.review_rating } : null,
    can_review: row.status === 'completed' && !row.review_id,
    payment: row.pay_status && row.pay_status !== 'cancelled' ? {
      amount: Number(row.pay_amount), status: row.pay_status, method: row.pay_method,
      platform_fee: Number(row.pay_fee), is_test: Boolean(row.pay_test), ref: row.pay_ref, paid_at: row.pay_paid_at, requested_at: row.pay_requested_at
    } : null
  };
}

// --- Consumer -----------------------------------------------------------------

async function create(consumerId, { listing_id, preferred_datetime, service_address, job_description, budget }) {
  return inTransaction(async (conn) => {
    // The listing must be bookable: active, in an active category, and
    // its provider approved, active and verified (same rule as search)
    const [rows] = await conn.query(
      `SELECT sl.listing_id, sl.provider_id, sl.title, pp.user_id AS provider_user_id
       FROM service_listings sl
       JOIN provider_profiles pp ON pp.provider_id = sl.provider_id
       JOIN users u ON u.user_id = pp.user_id
       JOIN categories c ON c.category_id = sl.category_id
       JOIN categories p ON p.category_id = c.parent_id
       WHERE sl.listing_id = ? AND sl.is_active = TRUE AND c.is_active = TRUE AND p.is_active = TRUE
         AND pp.status = 'approved' AND u.is_active = TRUE AND u.is_verified = TRUE`, [listing_id]);
    const listing = rows[0];
    if (!listing) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { listing_id: 'This service is not available for booking' });
    }

    // One open booking per consumer per service, so nobody floods a provider
    const [open] = await conn.query(
      'SELECT booking_id FROM bookings WHERE consumer_id = ? AND listing_id = ? AND status IN (?)',
      [consumerId, listing_id, OPEN]);
    if (open.length) {
      throw new AppError(409, 'ALREADY_BOOKED', 'You already have an open booking for this service.');
    }

    const [result] = await conn.query(
      `INSERT INTO bookings (consumer_id, listing_id, provider_id, preferred_datetime, service_address, job_description, budget)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [consumerId, listing_id, listing.provider_id, preferred_datetime, service_address, job_description || null, budget ?? null]);

    await notifyUser(conn, { userId: listing.provider_user_id, type: 'booking_status', bookingId: result.insertId,
      message: `New booking request for "${listing.title}".`.slice(0, 255) });
    return result.insertId;
  });
}

async function listForConsumer(consumerId, { status, page = 1, limit = 20 }) {
  return list('b.consumer_id = ?', [consumerId], { status, page, limit });
}

async function getForConsumer(consumerId, bookingId) {
  return getOne('b.booking_id = ? AND b.consumer_id = ?', [bookingId, consumerId]);
}

async function cancelByConsumer(consumerId, bookingId, reason) {
  return inTransaction(async (conn) => {
    const [result] = await conn.query(
      `UPDATE bookings SET status = 'cancelled', cancelled_by = 'consumer', cancel_reason = ?
       WHERE booking_id = ? AND consumer_id = ? AND status IN ('pending', 'accepted')`,
      [reason || null, bookingId, consumerId]);
    if (result.affectedRows !== 1) await explainRefusal(conn, 'b.consumer_id = ?', consumerId, bookingId, 'cancel');
    const [[b]] = await conn.query(
      'SELECT pp.user_id FROM bookings b JOIN provider_profiles pp ON pp.provider_id = b.provider_id WHERE b.booking_id = ?', [bookingId]);
    await notifyUser(conn, { userId: b.user_id, type: 'booking_status', bookingId,
      message: `A customer cancelled booking #${bookingId}.` + (reason ? ` Reason: ${reason}` : '') });
  });
}

// --- Provider ---------------------------------------------------------------------

async function listForProvider(providerId, { status, page = 1, limit = 20 }) {
  return list('b.provider_id = ?', [providerId], { status, page, limit });
}

async function getForProvider(providerId, bookingId) {
  return getOne('b.booking_id = ? AND b.provider_id = ?', [bookingId, providerId]);
}

// Provider actions: from which statuses each one is allowed
const PROVIDER_ACTIONS = {
  accept:   { from: ['pending'],                 to: 'accepted',    message: (id) => `Your booking #${id} was accepted.` },
  start:    { from: ['accepted'],                to: 'in_progress', message: (id) => `Work on booking #${id} has started.` },
  complete: { from: ['accepted', 'in_progress'], to: 'completed',   message: (id) => `Booking #${id} is completed. You can now leave a review.` },
  cancel:   { from: ['pending', 'accepted'],     to: 'cancelled',   message: (id, reason) => `Booking #${id} was cancelled by the provider. Reason: ${reason}` }
};

async function providerAction(providerId, bookingId, action, reason) {
  const rule = PROVIDER_ACTIONS[action];
  return inTransaction(async (conn) => {
    const [result] = action === 'cancel'
      ? await conn.query(
          `UPDATE bookings SET status = 'cancelled', cancelled_by = 'provider', cancel_reason = ?
           WHERE booking_id = ? AND provider_id = ? AND status IN (?)`, [reason, bookingId, providerId, rule.from])
      : await conn.query(
          'UPDATE bookings SET status = ? WHERE booking_id = ? AND provider_id = ? AND status IN (?)',
          [rule.to, bookingId, providerId, rule.from]);
    if (result.affectedRows !== 1) await explainRefusal(conn, 'b.provider_id = ?', providerId, bookingId, action);

    const [[b]] = await conn.query('SELECT consumer_id FROM bookings WHERE booking_id = ?', [bookingId]);
    await notifyUser(conn, { userId: b.consumer_id, type: 'booking_status', bookingId,
      message: rule.message(bookingId, reason).slice(0, 255) });
  });
}

// --- Admin (read only) ---------------------------------------------------------------

async function listAll({ status, from, to, page = 1, limit = 20 }) {
  // from / to are dates ("2026-12-22"); "to" includes the whole day
  const where = ['1 = 1'];
  const params = [];
  if (from) { where.push('b.preferred_datetime >= ?'); params.push(`${from} 00:00:00`); }
  if (to) { where.push('b.preferred_datetime < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(to); }
  return list(where.join(' AND '), params, { status, page, limit });
}

// --- Shared helpers -------------------------------------------------------------------

async function list(ownerSql, ownerParams, { status, page, limit }) {
  const where = [ownerSql];
  const params = [...ownerParams];
  if (status) { where.push('b.status = ?'); params.push(status); }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM bookings b WHERE ${whereSql}`, params);
  const [rows] = await pool.query(
    `${BOOKING_SELECT} WHERE ${whereSql} ORDER BY b.created_at DESC, b.booking_id DESC LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]);
  return { results: rows.map(shape), total, page, limit, pages: Math.ceil(total / limit) };
}

async function getOne(whereSql, params) {
  const [rows] = await pool.query(`${BOOKING_SELECT} WHERE ${whereSql}`, params);
  // Someone else's booking looks exactly like a missing one
  if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Booking not found.');
  return shape(rows[0]);
}

// Called when an UPDATE changed nothing: was it missing, or the wrong status?
async function explainRefusal(conn, ownerSql, ownerId, bookingId, action) {
  const [rows] = await conn.query(`SELECT b.status FROM bookings b WHERE b.booking_id = ? AND ${ownerSql}`, [bookingId, ownerId]);
  if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Booking not found.');
  throw new AppError(409, 'INVALID_STATUS', `A booking that is ${rows[0].status.replace('_', ' ')} cannot be changed with "${action}".`);
}

module.exports = {
  create, listForConsumer, getForConsumer, cancelByConsumer,
  listForProvider, getForProvider, providerAction, listAll, OPEN
};

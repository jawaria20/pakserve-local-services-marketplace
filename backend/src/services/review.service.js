// backend/src/services/review.service.js
// Reviews: one per COMPLETED booking, written by that booking's
// consumer. The provider may reply once. An admin may hide a review
// with a reason; it stays in the database for history (never deleted).
// The provider's avg_rating and review_count are recalculated from
// VISIBLE reviews inside the same transaction as every change.

const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { notifyUser } = require('../utils/notify');
const { logAdminAction } = require('../utils/audit');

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

async function recalculateRating(conn, providerId) {
  await conn.query(
    `UPDATE provider_profiles SET
       avg_rating   = COALESCE((SELECT ROUND(AVG(rating), 1) FROM reviews WHERE provider_id = ? AND is_hidden = FALSE), 0),
       review_count = (SELECT COUNT(*) FROM reviews WHERE provider_id = ? AND is_hidden = FALSE)
     WHERE provider_id = ?`, [providerId, providerId, providerId]);
}

// --- Consumer -------------------------------------------------------------

async function create(consumerId, bookingId, { rating, comment }) {
  return inTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT b.status, b.provider_id, pp.user_id AS provider_user_id
       FROM bookings b JOIN provider_profiles pp ON pp.provider_id = b.provider_id
       WHERE b.booking_id = ? AND b.consumer_id = ? FOR UPDATE`, [bookingId, consumerId]);
    const booking = rows[0];
    if (!booking) throw new AppError(404, 'NOT_FOUND', 'Booking not found.');
    if (booking.status !== 'completed') {
      throw new AppError(409, 'NOT_COMPLETED', 'You can review a booking only after it is completed.');
    }
    try {
      const [result] = await conn.query(
        'INSERT INTO reviews (booking_id, consumer_id, provider_id, rating, comment) VALUES (?, ?, ?, ?, ?)',
        [bookingId, consumerId, booking.provider_id, rating, comment || null]);
      await recalculateRating(conn, booking.provider_id);
      await notifyUser(conn, { userId: booking.provider_user_id, type: 'review', bookingId,
        message: `You received a ${rating}-star review for booking #${bookingId}.` });
      return result.insertId;
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'ALREADY_REVIEWED', 'You have already reviewed this booking.');
      throw err;
    }
  });
}

// --- Provider ----------------------------------------------------------------

async function listForProvider(providerId) {
  const [rows] = await pool.query(
    `SELECT r.review_id, r.booking_id, r.rating, r.comment, r.provider_response, r.is_hidden, r.created_at,
            SUBSTRING_INDEX(u.full_name, ' ', 1) AS reviewer
     FROM reviews r JOIN users u ON u.user_id = r.consumer_id
     WHERE r.provider_id = ? ORDER BY r.created_at DESC`, [providerId]);
  return rows.map(r => ({ ...r, is_hidden: Boolean(r.is_hidden) }));
}

async function respond(providerId, reviewId, response) {
  const [result] = await pool.query(
    `UPDATE reviews SET provider_response = ?
     WHERE review_id = ? AND provider_id = ? AND provider_response IS NULL`, [response, reviewId, providerId]);
  if (result.affectedRows === 1) return;
  const [rows] = await pool.query('SELECT provider_response FROM reviews WHERE review_id = ? AND provider_id = ?', [reviewId, providerId]);
  if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Review not found.');
  throw new AppError(409, 'ALREADY_RESPONDED', 'You have already replied to this review.');
}

// --- Admin --------------------------------------------------------------------

async function listAll({ hidden, page = 1, limit = 20 }) {
  const where = hidden === undefined ? '1 = 1' : 'r.is_hidden = ?';
  const params = hidden === undefined ? [] : [hidden];
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM reviews r WHERE ${where}`, params);
  const [rows] = await pool.query(
    `SELECT r.review_id, r.booking_id, r.rating, r.comment, r.provider_response, r.is_hidden, r.hidden_reason,
            r.hidden_at, a.full_name AS hidden_by, r.created_at,
            cu.full_name AS consumer_name, pu.full_name AS provider_name, r.provider_id
     FROM reviews r
     JOIN users cu ON cu.user_id = r.consumer_id
     JOIN provider_profiles pp ON pp.provider_id = r.provider_id
     JOIN users pu ON pu.user_id = pp.user_id
     LEFT JOIN users a ON a.user_id = r.hidden_by
     WHERE ${where} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  return { results: rows.map(r => ({ ...r, is_hidden: Boolean(r.is_hidden) })), total, page, limit, pages: Math.ceil(total / limit) };
}

// Hide (with a reason) or show again. Hidden reviews keep all their data.
async function setHidden(adminId, reviewId, hide, reason) {
  return inTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT provider_id, is_hidden FROM reviews WHERE review_id = ? FOR UPDATE', [reviewId]);
    if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Review not found.');
    if (Boolean(rows[0].is_hidden) === hide) {
      throw new AppError(409, hide ? 'ALREADY_HIDDEN' : 'NOT_HIDDEN', hide ? 'This review is already hidden.' : 'This review is not hidden.');
    }
    if (hide) {
      await conn.query('UPDATE reviews SET is_hidden = TRUE, hidden_reason = ?, hidden_by = ?, hidden_at = NOW() WHERE review_id = ?',
        [reason, adminId, reviewId]);
    } else {
      await conn.query('UPDATE reviews SET is_hidden = FALSE, hidden_reason = NULL, hidden_by = NULL, hidden_at = NULL WHERE review_id = ?',
        [reviewId]);
    }
    await recalculateRating(conn, rows[0].provider_id);
    await logAdminAction(conn, { adminId, action: hide ? 'hide_review' : 'unhide_review',
      targetType: 'review', targetId: reviewId, reason: reason || null });
  });
}

module.exports = { create, listForProvider, respond, listAll, setHidden, recalculateRating };

// backend/src/services/notification.service.js
// The bell icon: each user sees and marks only their OWN notifications.

const pool = require('../config/db');
const AppError = require('../utils/AppError');

async function list(userId, { unread, page = 1, limit = 20 }) {
  const where = unread ? 'user_id = ? AND is_read = FALSE' : 'user_id = ?';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM notifications WHERE ${where}`, [userId]);
  const [[{ unread_count }]] = await pool.query(
    'SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = FALSE', [userId]);
  const [rows] = await pool.query(
    `SELECT notification_id, type, message, is_read, related_booking_id, created_at
     FROM notifications WHERE ${where} ORDER BY created_at DESC, notification_id DESC LIMIT ? OFFSET ?`,
    [userId, limit, (page - 1) * limit]);
  return {
    results: rows.map(n => ({ ...n, is_read: Boolean(n.is_read) })),
    unread_count, total, page, limit, pages: Math.ceil(total / limit)
  };
}

async function markRead(userId, notificationId) {
  const [result] = await pool.query(
    'UPDATE notifications SET is_read = TRUE WHERE notification_id = ? AND user_id = ?', [notificationId, userId]);
  if (result.affectedRows !== 1) throw new AppError(404, 'NOT_FOUND', 'Notification not found.');
}

async function markAllRead(userId) {
  const [result] = await pool.query('UPDATE notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE', [userId]);
  return result.affectedRows;
}

module.exports = { list, markRead, markAllRead };

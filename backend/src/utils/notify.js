// backend/src/utils/notify.js
// Adds a notification for a user (the bell icon) and, since Module 15,
// sends the same message by email.
// Pass the same connection as the change, so both are saved together.
//
// The email is sent a moment later, and only if the notification is
// really saved: if the change was rolled back, the row is gone and no
// email goes out. An email problem never breaks the booking itself.

const pool = require('../config/db');
const { sendNotificationEmail } = require('./email');

const EMAIL_DELAY_MS = () => Number(process.env.NOTIFY_EMAIL_DELAY_MS ?? 1500);

async function emailIfSaved(notificationId) {
  try {
    const [rows] = await pool.query(
      `SELECT n.type, n.message, n.related_booking_id, u.email, u.full_name, u.is_active
       FROM notifications n JOIN users u ON u.user_id = n.user_id WHERE n.notification_id = ?`, [notificationId]);
    const n = rows[0];
    if (!n || !n.is_active) return;
    await sendNotificationEmail(n, { type: n.type, message: n.message, bookingId: n.related_booking_id });
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') console.error(`Notification email ${notificationId} not sent: ${err.message}`);
  }
}

async function notifyUser(conn, { userId, type, message, bookingId = null }) {
  const [r] = await conn.query(
    'INSERT INTO notifications (user_id, type, message, related_booking_id) VALUES (?, ?, ?, ?)',
    [userId, type, message, bookingId]
  );
  if (process.env.NOTIFY_EMAILS !== 'off') {
    setTimeout(() => emailIfSaved(r.insertId), EMAIL_DELAY_MS()).unref();
  }
}

module.exports = { notifyUser, emailIfSaved };

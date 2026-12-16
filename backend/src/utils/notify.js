// backend/src/utils/notify.js
// Adds a notification for a user (the bell icon). Module 9 adds the
// pages to read them; here we only create them.
// Pass the same connection as the change, so both are saved together.

async function notifyUser(conn, { userId, type, message, bookingId = null }) {
  await conn.query(
    'INSERT INTO notifications (user_id, type, message, related_booking_id) VALUES (?, ?, ?, ?)',
    [userId, type, message, bookingId]
  );
}

module.exports = { notifyUser };

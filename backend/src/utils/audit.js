// backend/src/utils/audit.js
// Writes one line to admin_audit_log: which admin did what, to which
// record, and why. Pass the same connection as the change itself, so
// the change and its audit line are saved together (one transaction).
// The app can only ADD audit lines, never change or delete them (D8).

async function logAdminAction(conn, { adminId, action, targetType, targetId, reason = null }) {
  await conn.query(
    `INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason)
     VALUES (?, ?, ?, ?, ?)`,
    [adminId, action, targetType, targetId, reason]
  );
}

module.exports = { logAdminAction };

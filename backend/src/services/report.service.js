// backend/src/services/report.service.js
// "Report this profile": any logged-in user can report a public provider once
// (until the admin resolves it). The admin sees the list and marks reports resolved.

const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { logAdminAction } = require('../utils/audit');

const REASONS = ['fake_profile', 'wrong_information', 'rude_or_unsafe', 'spam', 'other'];

async function create(reporter, providerId, reason, details) {
  const [[p]] = await pool.query(
    `SELECT pp.provider_id, pp.user_id FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id
     WHERE pp.provider_id = ? AND pp.status = 'approved' AND u.is_active = TRUE`, [providerId]);
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
  if (p.user_id === reporter.user_id) throw new AppError(400, 'NOT_ALLOWED', 'You cannot report your own profile.');
  try {
    const [r] = await pool.query(
      'INSERT INTO profile_reports (provider_id, reporter_id, reason, details) VALUES (?, ?, ?, ?)',
      [providerId, reporter.user_id, reason, details || null]);
    return { report_id: r.insertId, status: 'open' };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      throw new AppError(409, 'ALREADY_REPORTED', 'You have already reported this profile. Our team is looking into it.');
    }
    throw err;
  }
}

async function list(status) {
  const [rows] = await pool.query(
    `SELECT r.report_id, r.provider_id, pu.full_name AS provider_name, r.reason, r.details, r.status,
            ru.full_name AS reporter_name, ru.email AS reporter_email, r.admin_note, r.created_at, r.resolved_at
     FROM profile_reports r
     JOIN provider_profiles pp ON pp.provider_id = r.provider_id
     JOIN users pu ON pu.user_id = pp.user_id
     JOIN users ru ON ru.user_id = r.reporter_id
     ${status ? 'WHERE r.status = ?' : ''}
     ORDER BY r.status = 'open' DESC, r.created_at DESC
     LIMIT 200`, status ? [status] : []);
  return rows;
}

async function resolve(admin, reportId, note) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Only an open report changes; a second click finds nothing to change
    const [r] = await conn.query(
      "UPDATE profile_reports SET status = 'resolved', admin_note = ?, resolved_by = ?, resolved_at = NOW() WHERE report_id = ? AND status = 'open'",
      [note || null, admin.user_id, reportId]);
    if (!r.affectedRows) {
      const [[exists]] = await conn.query('SELECT status FROM profile_reports WHERE report_id = ?', [reportId]);
      throw exists
        ? new AppError(409, 'ALREADY_RESOLVED', 'This report is already resolved.')
        : new AppError(404, 'NOT_FOUND', 'Report not found.');
    }
    // The audit log records it against the reported provider (target types are fixed in schema.sql)
    const [[rep]] = await conn.query('SELECT provider_id FROM profile_reports WHERE report_id = ?', [reportId]);
    await logAdminAction(conn, {
      adminId: admin.user_id, action: 'resolve_report', targetType: 'provider', targetId: rep.provider_id,
      reason: `Report #${reportId}${note ? `: ${note}` : ''}`.slice(0, 255)
    });
    await conn.commit();
    return { report_id: reportId, status: 'resolved' };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { create, list, resolve, REASONS };

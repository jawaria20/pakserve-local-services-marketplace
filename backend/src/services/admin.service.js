// backend/src/services/admin.service.js
// Admin work on providers and user accounts. Every decision:
//   1. changes the record,
//   2. writes an audit line (who, what, why),
//   3. tells the user with a notification,
// all in ONE transaction: saved together, or not at all.

const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { logAdminAction } = require('../utils/audit');
const { notifyUser } = require('../utils/notify');
const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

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

// --- Providers -------------------------------------------------------------

async function listProviders({ status, q, page = 1, limit = 20 }) {
  const where = ['1 = 1'];
  const params = [];
  if (status) { where.push('pp.status = ?'); params.push(status); }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(u.full_name LIKE ? OR u.email LIKE ? OR pp.cnic LIKE ?)');
    params.push(like, like, like);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id WHERE ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT pp.provider_id, u.user_id, u.full_name, u.email, u.city, pp.status, u.is_active, u.is_verified,
            pp.experience_years, pp.created_at, pp.reviewed_at,
            (SELECT c.name FROM provider_categories pc JOIN categories c ON c.category_id = pc.category_id
             WHERE pc.provider_id = pp.provider_id AND pc.is_primary = TRUE LIMIT 1) AS primary_service,
            (SELECT COUNT(*) FROM service_listings sl WHERE sl.provider_id = pp.provider_id AND sl.is_active = TRUE) AS active_listings
     FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id
     WHERE ${whereSql}
     ORDER BY FIELD(pp.status, 'pending', 'rejected', 'approved'), pp.created_at
     LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  return {
    results: rows.map(r => ({ ...r, is_active: Boolean(r.is_active), is_verified: Boolean(r.is_verified) })),
    total, page, limit, pages: Math.ceil(total / limit)
  };
}

// Everything the admin needs to decide, including the CNIC
async function getProvider(providerId) {
  const [[p]] = await pool.query(
    `SELECT pp.provider_id, u.user_id, u.full_name, u.email, u.phone, u.city, u.is_active, u.is_verified,
            pp.cnic, pp.experience_years, pp.description, pp.availability, pp.status, pp.rejection_reason,
            pp.reviewed_at, a.full_name AS decided_by, pp.created_at
     FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id
     LEFT JOIN users a ON a.user_id = pp.approved_by
     WHERE pp.provider_id = ?`, [providerId]);
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
  const [categories] = await pool.query(
    `SELECT c.name, pc.is_primary FROM provider_categories pc JOIN categories c ON c.category_id = pc.category_id
     WHERE pc.provider_id = ? ORDER BY pc.is_primary DESC, c.name`, [providerId]);
  const [areas] = await pool.query('SELECT city FROM provider_service_areas WHERE provider_id = ? ORDER BY city', [providerId]);
  const [listings] = await pool.query(
    'SELECT listing_id, title, price_min, price_max, is_active FROM service_listings WHERE provider_id = ? ORDER BY listing_id', [providerId]);
  const [photos] = await pool.query('SELECT image_id, file_path, caption FROM provider_portfolio WHERE provider_id = ?', [providerId]);
  return {
    ...p,
    is_active: Boolean(p.is_active), is_verified: Boolean(p.is_verified),
    categories: categories.map(c => ({ name: c.name, is_primary: Boolean(c.is_primary) })),
    service_areas: areas.map(a => a.city),
    listings: listings.map(l => ({ ...l, price_min: Number(l.price_min), price_max: Number(l.price_max), is_active: Boolean(l.is_active) })),
    portfolio: photos.map(ph => ({ image_id: ph.image_id, caption: ph.caption, url: `/uploads/${ph.file_path}` }))
  };
}

// Approve or reject a PENDING provider. The UPDATE only matches a
// pending row, so two admins clicking at once cannot both decide.
async function decideProvider(adminId, providerId, decision, reason) {
  return inTransaction(async (conn) => {
    const [[p]] = await conn.query(
      'SELECT pp.provider_id, pp.status, pp.user_id FROM provider_profiles pp WHERE pp.provider_id = ? FOR UPDATE', [providerId]);
    if (!p) throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
    if (p.status !== 'pending') {
      throw new AppError(409, 'NOT_PENDING', `This provider is already ${p.status}. Only pending providers can be approved or rejected.`);
    }

    if (decision === 'approve') {
      await conn.query(
        `UPDATE provider_profiles SET status = 'approved', rejection_reason = NULL, approved_by = ?, reviewed_at = NOW()
         WHERE provider_id = ?`, [adminId, providerId]);
      await logAdminAction(conn, { adminId, action: 'approve_provider', targetType: 'provider', targetId: providerId });
      await notifyUser(conn, { userId: p.user_id, type: 'approval',
        message: 'Your provider profile has been approved. Customers can now find and book you.' });
    } else {
      await conn.query(
        `UPDATE provider_profiles SET status = 'rejected', rejection_reason = ?, approved_by = ?, reviewed_at = NOW()
         WHERE provider_id = ?`, [reason, adminId, providerId]);
      await logAdminAction(conn, { adminId, action: 'reject_provider', targetType: 'provider', targetId: providerId, reason });
      await notifyUser(conn, { userId: p.user_id, type: 'approval',
        message: `Your provider profile was not approved. Reason: ${reason}`.slice(0, 255) });
    }
  });
}

// --- User accounts (suspend / reactivate) -------------------------------------

async function listUsers({ role, active, q, page = 1, limit = 20 }) {
  const where = ['1 = 1'];
  const params = [];
  if (role) { where.push('role = ?'); params.push(role); }
  if (active !== undefined) { where.push('is_active = ?'); params.push(active); }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(full_name LIKE ? OR email LIKE ?)');
    params.push(like, like);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM users WHERE ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT user_id, full_name, email, phone, role, city, is_verified, is_active, created_at
     FROM users WHERE ${whereSql} ORDER BY created_at DESC, user_id DESC LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]);
  return {
    results: rows.map(r => ({ ...r, is_verified: Boolean(r.is_verified), is_active: Boolean(r.is_active) })),
    total, page, limit, pages: Math.ceil(total / limit)
  };
}

// Suspension = is_active FALSE (decision 1: no 'suspended' status).
// The user is logged out at once (auth middleware checks every request)
// and suspended providers disappear from search.
async function setUserActive(adminId, userId, active, reason) {
  return inTransaction(async (conn) => {
    const [[u]] = await conn.query('SELECT user_id, role, is_active FROM users WHERE user_id = ? FOR UPDATE', [userId]);
    if (!u) throw new AppError(404, 'NOT_FOUND', 'User not found.');
    if (u.role === 'admin') throw new AppError(403, 'FORBIDDEN', 'Admin accounts cannot be suspended here.');
    if (Boolean(u.is_active) === active) {
      throw new AppError(409, active ? 'ALREADY_ACTIVE' : 'ALREADY_SUSPENDED',
        active ? 'This account is already active.' : 'This account is already suspended.');
    }
    await conn.query('UPDATE users SET is_active = ? WHERE user_id = ?', [active, userId]);
    await logAdminAction(conn, { adminId, action: active ? 'reactivate_user' : 'suspend_user',
      targetType: 'user', targetId: userId, reason: reason || null });
    if (active) {
      await notifyUser(conn, { userId, type: 'account_status', message: 'Your PakServe account has been reactivated.' });
    }
  });
}

// --- Dashboard numbers and audit log ------------------------------------------

// Real counts from the database for the admin dashboard (no made-up numbers)
async function stats() {
  const [[row]] = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM users WHERE role = 'consumer')                         AS consumers,
      (SELECT COUNT(*) FROM users WHERE role = 'provider')                         AS providers,
      (SELECT COUNT(*) FROM provider_profiles WHERE status = 'pending')            AS pending_providers,
      (SELECT COUNT(*) FROM users WHERE is_active = FALSE)                         AS suspended_users,
      (SELECT COUNT(*) FROM bookings)                                              AS bookings,
      (SELECT COUNT(*) FROM bookings WHERE status IN ('pending','accepted','in_progress')) AS open_bookings,
      (SELECT COUNT(*) FROM bookings WHERE status = 'completed')                   AS completed_bookings,
      (SELECT COUNT(*) FROM reviews)                                               AS reviews,
      (SELECT COUNT(*) FROM reviews WHERE is_hidden = TRUE)                        AS hidden_reviews,
      (SELECT COUNT(*) FROM service_listings WHERE is_active = TRUE)               AS active_listings`);
  return row;
}

async function auditLog({ targetType, page = 1, limit = 50 }) {
  const where = targetType ? 'l.target_type = ?' : '1 = 1';
  const params = targetType ? [targetType] : [];
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM admin_audit_log l WHERE ${where}`, params);
  const [rows] = await pool.query(
    `SELECT l.log_id, l.action, l.target_type, l.target_id, l.reason, l.created_at, u.full_name AS admin_name
     FROM admin_audit_log l JOIN users u ON u.user_id = l.admin_id
     WHERE ${where} ORDER BY l.created_at DESC, l.log_id DESC LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  return { results: rows, total, page, limit, pages: Math.ceil(total / limit) };
}


// --- Service listings (FR-ADMIN-04) ------------------------------------------
// status: 'live' = shown on the site, 'off' = switched off by the provider,
// 'hidden' = taken down by an admin.

async function listAllListings({ status, q, page = 1, limit = 20 }) {
  const where = ['1 = 1'];
  const params = [];
  if (status === 'live') where.push("sl.is_active = TRUE AND pp.status = 'approved' AND u.is_active = TRUE");
  else if (status === 'off') where.push('sl.is_active = FALSE AND sl.admin_hidden = FALSE');
  else if (status === 'hidden') where.push('sl.admin_hidden = TRUE');
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(sl.title LIKE ? OR u.full_name LIKE ? OR c.name LIKE ?)');
    params.push(like, like, like);
  }
  const from = `FROM service_listings sl
     JOIN provider_profiles pp ON pp.provider_id = sl.provider_id
     JOIN users u ON u.user_id = pp.user_id
     JOIN categories c ON c.category_id = sl.category_id`;
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} WHERE ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT sl.listing_id, sl.title, sl.description, sl.price_min, sl.price_max, sl.duration_estimate,
            sl.is_active, sl.admin_hidden, sl.admin_hidden_reason, sl.created_at,
            c.name AS category, pp.provider_id, pp.status AS provider_status, u.full_name AS provider_name, u.city
     ${from} WHERE ${whereSql}
     ORDER BY sl.admin_hidden DESC, sl.created_at DESC, sl.listing_id DESC
     LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  return {
    results: rows.map(r => ({ ...r, price_min: Number(r.price_min), price_max: Number(r.price_max),
      is_active: Boolean(r.is_active), admin_hidden: Boolean(r.admin_hidden) })),
    total, page, limit, pages: Math.ceil(total / limit)
  };
}

async function setListingHidden(adminId, listingId, hide, reason = null) {
  return inTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT sl.listing_id, sl.title, sl.admin_hidden, pp.user_id
       FROM service_listings sl JOIN provider_profiles pp ON pp.provider_id = sl.provider_id
       WHERE sl.listing_id = ? FOR UPDATE`, [listingId]);
    const l = rows[0];
    if (!l) throw new AppError(404, 'NOT_FOUND', 'Listing not found.');
    if (Boolean(l.admin_hidden) === hide) {
      throw new AppError(409, 'INVALID_STATUS', hide ? 'This listing is already hidden.' : 'This listing is not hidden.');
    }
    if (hide) {
      await conn.query('UPDATE service_listings SET admin_hidden = TRUE, admin_hidden_reason = ?, is_active = FALSE WHERE listing_id = ?', [reason, listingId]);
    } else {
      // Shown again: the provider's own on/off switch goes back on
      await conn.query('UPDATE service_listings SET admin_hidden = FALSE, admin_hidden_reason = NULL, is_active = TRUE WHERE listing_id = ?', [listingId]);
    }
    await logAdminAction(conn, { adminId, action: hide ? 'hide_listing' : 'unhide_listing', targetType: 'listing', targetId: listingId, reason });
    await notifyUser(conn, { userId: l.user_id, type: 'account_status',
      message: (hide ? `An admin took your service "${l.title}" off the site. Reason: ${reason}`
                     : `Your service "${l.title}" is back on the site.`).slice(0, 255) });
  });
}

module.exports = {
  listAllListings, setListingHidden, listProviders, getProvider, decideProvider, listUsers, setUserActive, stats, auditLog };

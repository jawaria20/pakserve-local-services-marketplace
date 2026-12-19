// backend/src/middleware/auth.js
// requireAuth: only logged-in users may continue.
// requireRole('admin'): only users with one of the given roles.
// Roles are always checked HERE, on the server. The frontend hiding a
// button is not security; this is.

const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { JWT_SECRET, JWT_ISSUER, COOKIE_NAME } = require('../config/auth');
const { parseCookies } = require('../utils/cookies');
const { passwordVersion } = require('../services/auth.service');

// Returns the logged-in user, or null for a guest (never throws for guests)
async function currentUser(req) {
  try {
    await requireAuth(req, null, () => {});
    return req.user;
  } catch (err) {
    if (err.status === 401) return null;
    throw err; // e.g. suspended account: let the caller report it
  }
}

async function requireAuth(req, res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!token) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { issuer: JWT_ISSUER, algorithms: ['HS256'] });
  } catch {
    throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  }

  // Load the user fresh on every request, so a suspension or a password
  // change takes effect immediately, not when the token expires.
  const [rows] = await pool.query(
    'SELECT user_id, full_name, email, role, city, is_active, password_hash FROM users WHERE user_id = ?',
    [payload.sub]
  );
  const user = rows[0];
  if (!user || user.password_hash && passwordVersion(user.password_hash) !== payload.pv) {
    throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  }
  if (!user.is_active) {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been suspended. Please contact PakServe support.');
  }

  delete user.password_hash; // never pass the hash further
  req.user = user;
  touchLastSeen(user.user_id);
  next();
}

// "Online": remember when this user last used the app. At most one write per
// minute per user, and never slows down or breaks the request if it fails.
function touchLastSeen(userId) {
  pool.query(
    'UPDATE users SET last_seen_at = NOW() WHERE user_id = ? AND (last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL 60 SECOND)',
    [userId]
  ).catch(() => {});
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.'));
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do this.'));
    }
    next();
  };
}

module.exports = { requireAuth, requireRole, currentUser };

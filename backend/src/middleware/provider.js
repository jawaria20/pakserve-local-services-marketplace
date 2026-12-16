// backend/src/middleware/provider.js
// After requireAuth + requireRole('provider'): finds the logged-in
// provider's profile and puts it on req.provider, so every provider
// route works only on the provider's OWN data.

const pool = require('../config/db');
const AppError = require('../utils/AppError');

async function loadProvider(req, res, next) {
  const [rows] = await pool.query(
    'SELECT provider_id, status FROM provider_profiles WHERE user_id = ?', [req.user.user_id]);
  if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Provider profile not found.');
  req.provider = rows[0];
  next();
}

module.exports = { loadProvider };

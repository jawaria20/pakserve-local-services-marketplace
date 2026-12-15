// backend/src/controllers/system.controller.js
// Small system endpoints: health check and the city list.

const pool = require('../config/db');
const { CITIES } = require('../config/cities');
const { sendSuccess } = require('../utils/response');

// GET /api/health  - is the API running, and can it reach MySQL?
async function health(req, res) {
  try {
    await pool.query('SELECT 1');
    return sendSuccess(res, { api: 'running', database: 'connected' });
  } catch (err) {
    console.error('Health check: database unreachable:', err.code);
    return res.status(503).json({
      success: false,
      error: { code: 'DATABASE_UNAVAILABLE', message: 'The API is running but cannot reach the database.' }
    });
  }
}

// GET /api/cities  - cities used by forms and search
function cities(req, res) {
  return sendSuccess(res, CITIES);
}

module.exports = { health, cities };

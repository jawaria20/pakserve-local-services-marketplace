// backend/src/config/auth.js
// Settings for logins, passwords and tokens, read from backend/.env.
// The server refuses to start if the JWT secret is missing or weak.

const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) {
  throw new Error('JWT_SECRET in backend/.env must be at least 32 characters. See .env.example.');
}

module.exports = Object.freeze({
  JWT_SECRET: secret,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '1d', // how long a login lasts
  JWT_ISSUER: 'pakserve',
  COOKIE_NAME: 'pakserve_token',
  COOKIE_MAX_AGE_MS: 24 * 60 * 60 * 1000,            // 1 day, matches JWT_EXPIRES_IN
  BCRYPT_COST: 12,                                    // same cost as the demo data
  VERIFY_TOKEN_HOURS: 24,                             // email verification link lifetime
  RESET_TOKEN_MINUTES: 60,                            // password reset link lifetime
  APP_URL: process.env.APP_URL || `http://localhost:${process.env.PORT || 5000}`
});

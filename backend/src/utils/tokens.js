// backend/src/utils/tokens.js
// One-time tokens for email links (verify email, reset password).
// The link holds the RAW token; the database stores only its SHA-256
// HASH. Someone who reads the database cannot use the links.

const crypto = require('crypto');

function createRawToken() {
  return crypto.randomBytes(32).toString('hex'); // 64 random hex characters
}

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex'); // 64 characters
}

module.exports = { createRawToken, hashToken };

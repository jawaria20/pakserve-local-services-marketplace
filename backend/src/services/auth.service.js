// backend/src/services/auth.service.js
// All database work for accounts: creating users, checking passwords,
// email-verification and password-reset tokens.
// Controllers call these functions; they never write SQL themselves.

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { createRawToken, hashToken } = require('../utils/tokens');
const settings = require('../config/auth');

// A short fingerprint of the password hash, stored inside the login
// token. When the password changes, old tokens stop working.
function passwordVersion(passwordHash) {
  return crypto.createHash('sha256').update(passwordHash).digest('hex').slice(0, 16);
}

function createLoginToken(user) {
  return jwt.sign(
    { sub: user.user_id, role: user.role, pv: passwordVersion(user.password_hash) },
    settings.JWT_SECRET,
    { expiresIn: settings.JWT_EXPIRES_IN, issuer: settings.JWT_ISSUER, algorithm: 'HS256' }
  );
}

// Turns a duplicate-key error into a clear message for the user
function duplicateError(err) {
  if (err.code !== 'ER_DUP_ENTRY') return err;
  if (err.message.includes('uq_users_email')) {
    return new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.', { email: 'This email is already registered' });
  }
  if (err.message.includes('uq_provider_profiles_cnic')) {
    return new AppError(409, 'CNIC_TAKEN', 'This CNIC is already registered.', { cnic: 'This CNIC is already registered' });
  }
  return err;
}

// --- Registration ------------------------------------------------------

async function insertUser(conn, data, role) {
  const passwordHash = await bcrypt.hash(data.password, settings.BCRYPT_COST);
  const [result] = await conn.query(
    `INSERT INTO users (full_name, email, password_hash, phone, role, city)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.full_name, data.email, passwordHash, data.phone, role, data.city]
  );
  return result.insertId;
}

async function registerConsumer(data) {
  try {
    const userId = await insertUser(pool, data, 'consumer');
    return { user_id: userId, full_name: data.full_name, email: data.email, role: 'consumer' };
  } catch (err) {
    throw duplicateError(err);
  }
}

// A provider needs TWO rows (users + provider_profiles). A transaction
// makes sure we never keep one without the other.
async function registerProvider(data) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const userId = await insertUser(conn, data, 'provider');
    await conn.query(
      `INSERT INTO provider_profiles (user_id, cnic, experience_years, description, status)
       VALUES (?, ?, ?, ?, 'pending')`,
      [userId, data.cnic, data.experience_years, data.description || null]
    );
    await conn.commit();
    return { user_id: userId, full_name: data.full_name, email: data.email, role: 'provider' };
  } catch (err) {
    await conn.rollback();
    throw duplicateError(err);
  } finally {
    conn.release();
  }
}

// --- One-time email tokens ----------------------------------------------

// Creates a new token (purpose: 'verify_email' or 'reset_password') and
// removes the user's older unused ones, so only the newest link works.
async function createEmailToken(userId, purpose, minutesValid) {
  const raw = createRawToken();
  await pool.query('DELETE FROM auth_tokens WHERE user_id = ? AND purpose = ? AND used_at IS NULL', [userId, purpose]);
  await pool.query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
     VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
    [userId, purpose, hashToken(raw), minutesValid]
  );
  return raw;
}

// Marks a token as used and returns its user id. Works only once, and
// only before it expires. The UPDATE ... WHERE used_at IS NULL is atomic,
// so two clicks at the same moment cannot both succeed.
async function useEmailToken(raw, purpose, conn = pool) {
  const tokenHash = hashToken(raw);
  const [result] = await conn.query(
    `UPDATE auth_tokens SET used_at = NOW()
     WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > NOW()`,
    [tokenHash, purpose]
  );
  if (result.affectedRows !== 1) {
    throw new AppError(400, 'INVALID_LINK', 'This link is invalid or has expired. Please request a new one.');
  }
  const [rows] = await conn.query('SELECT user_id FROM auth_tokens WHERE token_hash = ?', [tokenHash]);
  return rows[0].user_id;
}

async function createVerificationToken(userId) {
  return createEmailToken(userId, 'verify_email', settings.VERIFY_TOKEN_HOURS * 60);
}

async function verifyEmail(raw) {
  const userId = await useEmailToken(raw, 'verify_email');
  await pool.query('UPDATE users SET is_verified = TRUE WHERE user_id = ?', [userId]);
}

// --- Login ----------------------------------------------------------------

// A real bcrypt hash of a random value: used when the email is unknown,
// so a wrong email takes as long as a wrong password and attackers
// cannot tell which emails exist by measuring time.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), settings.BCRYPT_COST);

async function login(email, password) {
  const [rows] = await pool.query(
    'SELECT user_id, full_name, email, password_hash, role, city, is_verified, is_active FROM users WHERE email = ?',
    [email]
  );
  const user = rows[0];
  const passwordOk = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);

  if (!user || !passwordOk) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  if (!user.is_verified) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email first. Check your inbox or request a new link.');
  }
  if (!user.is_active) {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been suspended. Please contact PakServe support.');
  }

  const token = createLoginToken(user);
  return { token, user: publicUser(user) };
}

// --- Users ------------------------------------------------------------------

async function findUserByEmail(email) {
  const [rows] = await pool.query('SELECT user_id, full_name, email, is_verified, is_active FROM users WHERE email = ?', [email]);
  return rows[0] || null;
}

// The safe view of a user: never the password hash
function publicUser(u) {
  return { user_id: u.user_id, full_name: u.full_name, email: u.email, role: u.role, city: u.city };
}

// Current user, plus the approval status for providers
async function getMe(userId) {
  const [rows] = await pool.query(
    `SELECT u.user_id, u.full_name, u.email, u.phone, u.role, u.city, u.is_verified, u.created_at,
            pp.provider_id, pp.status AS provider_status, pp.rejection_reason
     FROM users u
     LEFT JOIN provider_profiles pp ON pp.user_id = u.user_id
     WHERE u.user_id = ?`,
    [userId]
  );
  const me = rows[0];
  if (me.role !== 'provider') {
    delete me.provider_id; delete me.provider_status; delete me.rejection_reason;
  }
  return me;
}

// --- My account (FR-AUTH-08) --------------------------------------------------

// Name, mobile and city. Email is the login and stays as it is.
async function updateMe(userId, { full_name, phone, city }) {
  const sets = [];
  const params = [];
  if (full_name !== undefined) { sets.push('full_name = ?'); params.push(full_name); }
  if (phone !== undefined) { sets.push('phone = ?'); params.push(phone); }
  if (city !== undefined) { sets.push('city = ?'); params.push(city); }
  if (sets.length) await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE user_id = ?`, [...params, userId]);
  return getMe(userId);
}

// Needs the current password. Other devices are logged out because the
// password fingerprint in their login token no longer matches; this
// device gets a fresh token.
async function changePassword(userId, currentPassword, newPassword) {
  const [rows] = await pool.query('SELECT user_id, role, password_hash FROM users WHERE user_id = ?', [userId]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { current_password: 'Current password is not correct' });
  }
  if (currentPassword === newPassword) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { new_password: 'Choose a password different from the current one' });
  }
  const hash = await bcrypt.hash(newPassword, settings.BCRYPT_COST);
  await pool.query('UPDATE users SET password_hash = ? WHERE user_id = ?', [hash, userId]);
  await pool.query("DELETE FROM auth_tokens WHERE user_id = ? AND purpose = 'reset_password' AND used_at IS NULL", [userId]);
  return createLoginToken({ ...user, password_hash: hash });
}

// --- Password reset ---------------------------------------------------------

async function createResetToken(userId) {
  return createEmailToken(userId, 'reset_password', settings.RESET_TOKEN_MINUTES);
}

async function resetPassword(raw, newPassword) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const userId = await useEmailToken(raw, 'reset_password', conn);
    const hash = await bcrypt.hash(newPassword, settings.BCRYPT_COST);
    // Opening the emailed link also proves the user owns the email address
    await conn.query('UPDATE users SET password_hash = ?, is_verified = TRUE WHERE user_id = ?', [hash, userId]);
    // Other unused reset links for this user stop working too
    await conn.query(
      "DELETE FROM auth_tokens WHERE user_id = ? AND purpose = 'reset_password' AND used_at IS NULL", [userId]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  passwordVersion, registerConsumer, registerProvider, createVerificationToken, verifyEmail,
  login, findUserByEmail, getMe, createResetToken, resetPassword, updateMe, changePassword
};

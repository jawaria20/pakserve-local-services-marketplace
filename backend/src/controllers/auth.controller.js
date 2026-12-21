// backend/src/controllers/auth.controller.js
// Receives each authentication request, calls the service, and sends
// the response. Express 5 passes any thrown error to errorHandler.js.

const auth = require('../services/auth.service');
const { currentUser } = require('../middleware/auth');
const { sendVerificationEmail, sendPasswordResetEmail } = require('../utils/email');
const { sendSuccess } = require('../utils/response');
const { COOKIE_NAME, COOKIE_MAX_AGE_MS } = require('../config/auth');

// The login token lives in an httpOnly cookie: page JavaScript cannot
// read it, so a script injected into a page cannot steal it.
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'strict',                              // not sent from other websites
  secure: process.env.NODE_ENV === 'production',   // HTTPS only on the live site
  path: '/'
});

async function registerConsumer(req, res) {
  const user = await auth.registerConsumer(req.body);
  const raw = await auth.createVerificationToken(user.user_id);
  await sendVerificationEmail(user, raw);
  sendSuccess(res, { user }, 201, 'Account created. Please check your email to verify your address.');
}

async function registerProvider(req, res) {
  const user = await auth.registerProvider(req.body);
  const raw = await auth.createVerificationToken(user.user_id);
  await sendVerificationEmail(user, raw);
  sendSuccess(res, { user, provider_status: 'pending' }, 201,
    'Account created. Please verify your email. An admin will review your provider profile.');
}

async function verifyEmail(req, res) {
  await auth.verifyEmail(req.body.token);
  sendSuccess(res, null, 200, 'Email verified. You can now log in.');
}

// Same answer whether or not the email exists, so this cannot be used
// to discover who has an account.
async function resendVerification(req, res) {
  const user = await auth.findUserByEmail(req.body.email);
  if (user && !user.is_verified && user.is_active) {
    const raw = await auth.createVerificationToken(user.user_id);
    await sendVerificationEmail(user, raw);
  }
  sendSuccess(res, null, 200, 'If this email needs verifying, a new link has been sent.');
}

async function login(req, res) {
  const { token, user } = await auth.login(req.body.email, req.body.password);
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: COOKIE_MAX_AGE_MS });
  sendSuccess(res, { user }, 200, 'Logged in.');
}

async function logout(req, res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
  sendSuccess(res, null, 200, 'Logged out.');
}

// For the website header: who is logged in? Guests get user: null with
// status 200 (not an error), so the browser console stays clean.
async function session(req, res) {
  let user = null;
  try {
    const u = await currentUser(req);
    if (u) user = await auth.getMe(u.user_id);
  } catch { user = null; }
  sendSuccess(res, { user });
}

async function me(req, res) {
  sendSuccess(res, await auth.getMe(req.user.user_id));
}

// Same answer whether or not the email exists (see resendVerification)
async function forgotPassword(req, res) {
  const user = await auth.findUserByEmail(req.body.email);
  if (user && user.is_active) {
    const raw = await auth.createResetToken(user.user_id);
    await sendPasswordResetEmail(user, raw);
  }
  sendSuccess(res, null, 200, 'If an account exists for this email, a reset link has been sent.');
}

async function resetPassword(req, res) {
  await auth.resetPassword(req.body.token, req.body.password);
  res.clearCookie(COOKIE_NAME, cookieOptions());
  sendSuccess(res, null, 200, 'Password changed. Please log in with your new password.');
}

async function updateMe(req, res) {
  const { matchedData } = require('express-validator');
  const data = matchedData(req, { locations: ['body'] });
  sendSuccess(res, await auth.updateMe(req.user.user_id, data), 200, 'Your details are saved.');
}

async function changePassword(req, res) {
  const token = await auth.changePassword(req.user.user_id, req.body.current_password, req.body.new_password);
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: COOKIE_MAX_AGE_MS });
  sendSuccess(res, null, 200, 'Password changed. Other devices have been logged out.');
}

module.exports = {
  updateMe, changePassword,
  registerConsumer, registerProvider, verifyEmail, resendVerification,
  login, logout, me, session, forgotPassword, resetPassword
};

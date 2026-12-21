// backend/src/routes/auth.routes.js
// All /api/auth/... addresses. Each line: address, then checkpoints in
// order (rate limit -> input rules -> validate -> controller).

const express = require('express');
const rules = require('../validators/auth.validators');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const { loginLimiter, registerLimiter, emailLimiter } = require('../middleware/rateLimits');
const c = require('../controllers/auth.controller');

const router = express.Router();

router.post('/register/consumer',   registerLimiter, rules.registerConsumer, validate, c.registerConsumer);
router.post('/register/provider',   registerLimiter, rules.registerProvider, validate, c.registerProvider);
router.post('/verify-email',        rules.tokenOnly, validate, c.verifyEmail);
router.post('/resend-verification', emailLimiter, rules.emailOnly, validate, c.resendVerification);
router.post('/login',               loginLimiter, rules.login, validate, c.login);
router.post('/logout',              c.logout);
router.get('/me',                   requireAuth, c.me);
router.patch('/me',                 requireAuth, rules.updateMe, validate, c.updateMe);
router.post('/change-password',     requireAuth, loginLimiter, rules.changePassword, validate, c.changePassword);
router.get('/session',              c.session);
router.post('/forgot-password',     emailLimiter, rules.emailOnly, validate, c.forgotPassword);
router.post('/reset-password',      rules.resetPassword, validate, c.resetPassword);

module.exports = router;

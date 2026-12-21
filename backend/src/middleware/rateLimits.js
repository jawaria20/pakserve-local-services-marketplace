// backend/src/middleware/rateLimits.js
// Limits how often one IP address may try sensitive actions, so nobody
// can guess passwords or flood inboxes by sending thousands of requests.

const { rateLimit } = require('express-rate-limit');

function limiter(windowMinutes, max) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || max, // tests raise this
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({
      success: false,
      error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait a few minutes and try again.' }
    })
  });
}

module.exports = {
  loginLimiter: limiter(15, 10),    // 10 login attempts per 15 minutes
  registerLimiter: limiter(60, 10), // 10 registrations per hour
  emailLimiter: limiter(15, 5),     // 5 verification/reset emails per 15 minutes
  reportLimiter: limiter(60, 10),   // 10 profile reports per hour
  payLimiter: limiter(15, 10),      // 10 payment tries per 15 minutes
  assistantLimiter: limiter(60, 20) // 20 assistant questions per hour
};

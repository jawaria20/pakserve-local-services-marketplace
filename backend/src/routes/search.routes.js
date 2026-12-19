// backend/src/routes/search.routes.js
// Public: /api/search, /api/providers/:id and /api/skills (no login needed)
// Reporting a profile needs a login.

const express = require('express');
const rules = require('../validators/search.validators');
const validate = require('../middleware/validate');
const c = require('../controllers/search.controller');
const { requireAuth } = require('../middleware/auth');
const { reportLimiter } = require('../middleware/rateLimits');

const router = express.Router();

router.get('/search',        rules.search, validate, c.search);
router.get('/providers/:id', rules.providerId, validate, c.provider);
router.get('/skills',        rules.skills, validate, c.skills);
router.post('/providers/:id/report', requireAuth, reportLimiter, rules.report, validate, c.report);

module.exports = router;

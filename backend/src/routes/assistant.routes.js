// backend/src/routes/assistant.routes.js
// POST /api/assistant  { "message": "mera AC thanda nahi kar raha", "city": "Multan" }
// Open to guests too; limited to 20 questions per hour per visitor.

const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { assistantLimiter } = require('../middleware/rateLimits');
const { CITIES } = require('../config/cities');
const assistant = require('../services/assistant.service');
const { sendSuccess } = require('../utils/response');

const router = express.Router();
const rules = [
  body('message').isString().withMessage('Tell us about the job').trim()
    .isLength({ min: 3, max: 500 }).withMessage('Write 3 to 500 characters'),
  body('city').optional({ values: 'falsy' }).isIn(CITIES).withMessage('Choose a city from the list')
];

router.post('/', assistantLimiter, rules, validate, async (req, res) => {
  sendSuccess(res, await assistant.suggest(req.body.message, req.body.city || null));
});

module.exports = router;

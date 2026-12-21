// backend/src/routes/booking.routes.js
// /api/bookings: a consumer's own bookings (and their reviews).

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const validate = require('../middleware/validate');
const rules = require('../validators/booking.validators');
const c = require('../controllers/booking.controller');
const { payLimiter } = require('../middleware/rateLimits');

const router = express.Router();
router.use(requireAuth, requireRole('consumer'));

router.post('/',            rules.create, validate, c.create);
router.get('/',             rules.list, validate, c.myList);
router.get('/:id',          rules.id, validate, c.myOne);
router.post('/:id/cancel',  rules.consumerCancel, validate, c.consumerCancel);
router.post('/:id/review',  rules.review, validate, c.review);
router.post('/:id/pay',     payLimiter, rules.payOnline, validate, c.payOnline);   // Module 14

module.exports = router;

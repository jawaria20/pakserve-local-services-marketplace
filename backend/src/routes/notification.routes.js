// backend/src/routes/notification.routes.js
// /api/notifications: the bell icon, for every logged-in user.

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const rules = require('../validators/booking.validators');
const c = require('../controllers/booking.controller');

const router = express.Router();
router.use(requireAuth);

router.get('/',           rules.notifications, validate, c.notificationList);
router.post('/read-all',  c.notificationReadAll);
router.post('/:id/read',  rules.id, validate, c.notificationRead);

module.exports = router;

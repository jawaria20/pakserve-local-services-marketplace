// backend/src/routes/index.js
// The main API router. Every route here starts with /api
// (see app.js). New modules add their routers below.

const express = require('express');
const system = require('../controllers/system.controller');

const router = express.Router();

router.get('/health', system.health);
router.get('/cities', system.cities);

router.use('/auth', require('./auth.routes'));                // Module 3
router.use('/categories', require('./category.routes'));      // Module 4
router.use('/provider', require('./provider.routes'));        // Module 5
router.use('/bookings', require('./booking.routes'));         // Modules 7-8: consumer bookings and reviews
router.use('/notifications', require('./notification.routes')); // Module 9
router.use('/assistant', require('./assistant.routes'));      // Module 16: AI service assistant (EN-01)
router.use('/', require('./search.routes'));                  // Module 6: /search, /providers/:id
router.use('/admin', require('./admin.routes'));              // admin only

module.exports = router;

// backend/src/routes/provider.routes.js
// Every /api/provider/... address: the logged-in provider's OWN
// business. The first line protects all of them.

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { loadProvider } = require('../middleware/provider');
const { singleImage } = require('../middleware/upload');
const validate = require('../middleware/validate');
const rules = require('../validators/provider.validators');
const c = require('../controllers/provider.controller');
const bookingRules = require('../validators/booking.validators');
const b = require('../controllers/booking.controller');

const router = express.Router();
router.use(requireAuth, requireRole('provider'), loadProvider);

router.get('/profile',             c.getProfile);
router.patch('/profile',           rules.updateProfile, validate, c.updateProfile);
router.post('/profile/resubmit',   c.resubmit);

router.put('/categories',          rules.setCategories, validate, c.setCategories);
router.put('/service-areas',       rules.setServiceAreas, validate, c.setServiceAreas);
router.put('/hours',               rules.setHours, validate, c.setHours);
router.put('/skills',              rules.setSkills, validate, c.setSkills);

router.post('/photo',              singleImage, c.setProfilePhoto);       // the provider's own photo
router.delete('/photo',            c.removeProfilePhoto);

router.get('/listings',            c.listListings);
router.post('/listings',           rules.createListing, validate, c.createListing);
router.patch('/listings/:id',      rules.updateListing, validate, c.updateListing);

router.get('/portfolio',           c.listPhotos);
router.post('/portfolio',          singleImage, rules.photoCaption, validate, c.addPhoto);
router.delete('/portfolio/:id',    rules.photoId, validate, c.deletePhoto);

router.get('/bookings',               bookingRules.list, validate, b.providerList);
router.get('/bookings/:id',           bookingRules.id, validate, b.providerOne);
router.post('/bookings/:id/accept',   bookingRules.id, validate, b.providerAction('accept'));
router.post('/bookings/:id/start',    bookingRules.id, validate, b.providerAction('start'));
router.post('/bookings/:id/complete', bookingRules.id, validate, b.providerAction('complete'));
router.post('/bookings/:id/cancel',   bookingRules.providerCancel, validate, b.providerAction('cancel'));
router.post('/bookings/:id/payment-request', bookingRules.payRequest, validate, b.payRequest);   // Module 14
router.post('/bookings/:id/payment-cancel',  bookingRules.id, validate, b.payCancel);
router.post('/bookings/:id/payment-cash',    bookingRules.id, validate, b.payCash);

router.get('/reviews',                b.providerReviews);
router.post('/reviews/:id/respond',   bookingRules.respond, validate, b.respond);

module.exports = router;

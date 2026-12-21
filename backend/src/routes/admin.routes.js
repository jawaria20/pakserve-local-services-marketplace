// backend/src/routes/admin.routes.js
// Every /api/admin/... address. The two lines below protect ALL of
// them: you must be logged in AND be an admin.

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const validate = require('../middleware/validate');
const categoryRules = require('../validators/category.validators');
const categories = require('../controllers/category.controller');
const adminRules = require('../validators/admin.validators');
const admin = require('../controllers/admin.controller');
const bookingRules = require('../validators/booking.validators');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

// Categories (Module 4)
router.get('/categories',       categories.adminList);
router.post('/categories',      categoryRules.create, validate, categories.create);
router.patch('/categories/:id', categoryRules.update, validate, categories.update);

// Providers: review and decide (Module 10, needed for the core journey)
router.get('/providers',              adminRules.listProviders, validate, admin.listProviders);
router.get('/providers/:id',          adminRules.id, validate, admin.getProvider);
router.post('/providers/:id/approve', adminRules.id, validate, admin.approve);
router.post('/providers/:id/reject',  adminRules.reject, validate, admin.reject);

// User accounts: suspend and reactivate (consumers and providers)
router.get('/users',                  adminRules.listUsers, validate, admin.listUsers);
router.post('/users/:id/suspend',     adminRules.suspend, validate, admin.suspend);
router.post('/users/:id/reactivate',  adminRules.reactivate, validate, admin.reactivate);

// Dashboard numbers, bookings overview, reviews, audit log
router.get('/stats',                  admin.stats);
router.get('/bookings',               bookingRules.adminBookings, validate, admin.listBookings);
router.get('/reviews',                bookingRules.adminReviews, validate, admin.listReviews);
router.post('/reviews/:id/hide',      bookingRules.hideReview, validate, admin.hideReview);
router.post('/reviews/:id/unhide',    bookingRules.id, validate, admin.unhideReview);
router.get('/audit-log',              bookingRules.auditLog, validate, admin.auditLog);

// Service listings: take down / show again (FR-ADMIN-04, migration 003)
router.get('/listings',               adminRules.listListings, validate, admin.listListings);
router.post('/listings/:id/hide',     adminRules.hideListing, validate, admin.hideListing);
router.post('/listings/:id/unhide',   adminRules.id, validate, admin.unhideListing);

// Payments overview (Module 14, read only)
router.get('/payments',               adminRules.listPayments, validate, admin.listPayments);

// Profile reports ("Report this profile")
router.get('/reports',                adminRules.listReports, validate, admin.listReports);
router.post('/reports/:id/resolve',   adminRules.resolveReport, validate, admin.resolveReport);

module.exports = router;

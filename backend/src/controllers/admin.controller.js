// backend/src/controllers/admin.controller.js

const { matchedData } = require('express-validator');
const reportService = require('../services/report.service');
const admin = require('../services/admin.service');
const bookings = require('../services/booking.service');
const reviews = require('../services/review.service');
const payments = require('../services/payment.service');
const { sendSuccess } = require('../utils/response');

async function listProviders(req, res) {
  const { status, q, page, limit } = matchedData(req, { locations: ['query'] }); // converted values
  sendSuccess(res, await admin.listProviders({ status: status || null, q: q || null, page: page || 1, limit: limit || 20 }));
}

async function getProvider(req, res) { sendSuccess(res, await admin.getProvider(req.params.id)); }

async function approve(req, res) {
  await admin.decideProvider(req.user.user_id, req.params.id, 'approve');
  sendSuccess(res, await admin.getProvider(req.params.id), 200, 'Provider approved.');
}

async function reject(req, res) {
  await admin.decideProvider(req.user.user_id, req.params.id, 'reject', req.body.reason);
  sendSuccess(res, await admin.getProvider(req.params.id), 200, 'Provider rejected.');
}

async function listUsers(req, res) {
  const { role, active, q, page, limit } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await admin.listUsers({
    role: role || null, active: active ? active === 'true' : undefined, q: q || null, page: page || 1, limit: limit || 20 }));
}

async function suspend(req, res) {
  await admin.setUserActive(req.user.user_id, req.params.id, false, req.body.reason);
  sendSuccess(res, null, 200, 'Account suspended.');
}

async function reactivate(req, res) {
  await admin.setUserActive(req.user.user_id, req.params.id, true, req.body && req.body.reason);
  sendSuccess(res, null, 200, 'Account reactivated.');
}

async function stats(req, res) { sendSuccess(res, await admin.stats()); }

async function listBookings(req, res) {
  const { status, from, to, page, limit } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await bookings.listAll({ status: status || null, from: from || null, to: to || null, page: page || 1, limit: limit || 20 }));
}

async function listListings(req, res) {
  const { status, q, page, limit } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await admin.listAllListings({ status: status || null, q: q || null, page: page || 1, limit: limit || 20 }));
}

async function hideListing(req, res) {
  await admin.setListingHidden(req.user.user_id, req.params.id, true, req.body.reason);
  sendSuccess(res, null, 200, 'Listing hidden.');
}

async function unhideListing(req, res) {
  await admin.setListingHidden(req.user.user_id, req.params.id, false);
  sendSuccess(res, null, 200, 'Listing shown again.');
}

async function listReviews(req, res) {
  const { hidden, page, limit } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await reviews.listAll({ hidden: hidden ? hidden === 'true' : undefined, page: page || 1, limit: limit || 20 }));
}

async function hideReview(req, res) {
  await reviews.setHidden(req.user.user_id, req.params.id, true, req.body.reason);
  sendSuccess(res, null, 200, 'Review hidden.');
}

async function unhideReview(req, res) {
  await reviews.setHidden(req.user.user_id, req.params.id, false, null);
  sendSuccess(res, null, 200, 'Review visible again.');
}

async function auditLog(req, res) {
  const { target_type, page, limit } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await admin.auditLog({ targetType: target_type || null, page: page || 1, limit: limit || 50 }));
}

// Profile reports
async function listReports(req, res) {
  const { status } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await reportService.list(status || null));
}

async function resolveReport(req, res) {
  sendSuccess(res, await reportService.resolve(req.user, req.params.id, req.body.note), 200, 'Report resolved.');
}

async function listPayments(req, res) {
  const { status, page, limit } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await payments.listAll({ status: status || null, page: page || 1, limit: limit || 20 }));
}

module.exports = {
  listPayments,
  listProviders, getProvider, approve, reject, listUsers, suspend, reactivate,
  stats, listBookings, listReviews, hideReview, unhideReview, auditLog,
  listReports, resolveReport, listListings, hideListing, unhideListing
};

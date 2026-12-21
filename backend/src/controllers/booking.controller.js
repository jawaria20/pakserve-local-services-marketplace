// backend/src/controllers/booking.controller.js
// Bookings, reviews and notifications for consumers and providers.

const { matchedData } = require('express-validator');
const bookings = require('../services/booking.service');
const reviews = require('../services/review.service');
const notifications = require('../services/notification.service');
const { sendSuccess } = require('../utils/response');
const payments = require('../services/payment.service');

const q = (req) => matchedData(req, { locations: ['query'] }); // converted query values

// --- Consumer ---------------------------------------------------------------
async function create(req, res) {
  const id = await bookings.create(req.user.user_id, req.body);
  sendSuccess(res, await bookings.getForConsumer(req.user.user_id, id), 201, 'Booking request sent to the provider.');
}
async function myList(req, res) { sendSuccess(res, await bookings.listForConsumer(req.user.user_id, q(req))); }
async function myOne(req, res) { sendSuccess(res, await bookings.getForConsumer(req.user.user_id, req.params.id)); }
async function consumerCancel(req, res) {
  await bookings.cancelByConsumer(req.user.user_id, req.params.id, req.body && req.body.reason);
  sendSuccess(res, await bookings.getForConsumer(req.user.user_id, req.params.id), 200, 'Booking cancelled.');
}
async function review(req, res) {
  await reviews.create(req.user.user_id, req.params.id, req.body);
  sendSuccess(res, await bookings.getForConsumer(req.user.user_id, req.params.id), 201, 'Thank you for your review.');
}

// --- Provider ----------------------------------------------------------------
const pid = (req) => req.provider.provider_id;
async function providerList(req, res) { sendSuccess(res, await bookings.listForProvider(pid(req), q(req))); }
async function providerOne(req, res) { sendSuccess(res, await bookings.getForProvider(pid(req), req.params.id)); }

const MESSAGES = { accept: 'Booking accepted.', start: 'Work started.', complete: 'Booking completed.', cancel: 'Booking cancelled.' };
function providerAction(action) {
  return async (req, res) => {
    await bookings.providerAction(pid(req), req.params.id, action, req.body && req.body.reason);
    sendSuccess(res, await bookings.getForProvider(pid(req), req.params.id), 200, MESSAGES[action]);
  };
}
async function providerReviews(req, res) { sendSuccess(res, await reviews.listForProvider(pid(req))); }
async function respond(req, res) {
  await reviews.respond(pid(req), req.params.id, req.body.response);
  sendSuccess(res, null, 200, 'Reply saved.');
}

// --- Notifications (any logged-in user) ------------------------------------------
async function notificationList(req, res) {
  const { unread, page, limit } = q(req);
  sendSuccess(res, await notifications.list(req.user.user_id, { unread: unread === 'true', page: page || 1, limit: limit || 20 }));
}
async function notificationRead(req, res) {
  await notifications.markRead(req.user.user_id, req.params.id);
  sendSuccess(res, null, 200, 'Marked as read.');
}
async function notificationReadAll(req, res) {
  sendSuccess(res, { updated: await notifications.markAllRead(req.user.user_id) }, 200, 'All marked as read.');
}

// --- Payments (Module 14) -------------------------------------------------------
async function payOnline(req, res) {
  const r = await payments.payOnline(req.user.user_id, req.params.id, req.body);
  sendSuccess(res, { receipt: r, booking: await bookings.getForConsumer(req.user.user_id, req.params.id) }, 200, 'Payment successful.');
}
async function payRequest(req, res) {
  await payments.request(pid(req), req.params.id, req.body.amount);
  sendSuccess(res, await bookings.getForProvider(pid(req), req.params.id), 200, 'Payment request sent to the customer.');
}
async function payCancel(req, res) {
  await payments.cancelRequest(pid(req), req.params.id);
  sendSuccess(res, await bookings.getForProvider(pid(req), req.params.id), 200, 'Payment request withdrawn.');
}
async function payCash(req, res) {
  await payments.confirmCash(pid(req), req.params.id);
  sendSuccess(res, await bookings.getForProvider(pid(req), req.params.id), 200, 'Cash payment recorded.');
}

module.exports = {
  payOnline, payRequest, payCancel, payCash,
  create, myList, myOne, consumerCancel, review,
  providerList, providerOne, providerAction, providerReviews, respond,
  notificationList, notificationRead, notificationReadAll
};

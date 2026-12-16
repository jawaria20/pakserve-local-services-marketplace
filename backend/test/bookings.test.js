// backend/test/bookings.test.js
// Automated tests for bookings, reviews and notifications.
// Run with: npm test
// A fresh test consumer (t7.…@example.test) books the demo plumber.
// At the end every test booking, review and notification is removed and
// the plumber's rating is recalculated, so the demo data is unchanged.
// (Audit lines stay: the app can never delete them, D8.)

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sentInTests } = require('../src/utils/email');
const { recalculateRating } = require('../src/services/review.service');
const { call, loginAs, TEST_ADMIN, ensureTestAdmin } = require('./helpers');

const EMAIL = `t7.consumer.${Date.now()}@example.test`;
const PASSWORD = 'Strong-pass-2026';
let server, base, me, plumber, electrician, admin, otherConsumer;
let plumberId, plumberListing, plumberListing2, kashifListing, myUserId;
const api = (method, p, body, cookie) => call(base, method, p, body, cookie);

// A date-time "days" from now, as a form would send it
function inDays(days) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const booking = (listing_id, extra = {}) => ({
  listing_id, preferred_datetime: inDays(2), service_address: 'House 12, Street 4, Model Town, Bahawalpur', job_description: 'Kitchen tap leaking', ...extra });
const listingOf = async (email) => (await pool.query(
  `SELECT sl.listing_id FROM service_listings sl JOIN provider_profiles pp ON pp.provider_id = sl.provider_id
   JOIN users u ON u.user_id = pp.user_id WHERE u.email = ? ORDER BY sl.listing_id`, [email]))[0].map(r => r.listing_id);

before(async () => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await ensureTestAdmin();
  await api('POST', '/auth/register/consumer', { full_name: 'Test Consumer Seven', email: EMAIL, password: PASSWORD, phone: '03007777777', city: 'Bahawalpur' });
  const token = [...sentInTests].reverse().find(e => e.to === EMAIL).text.match(/token=([0-9a-f]{64})/)[1];
  await api('POST', '/auth/verify-email', { token });
  me = await loginAs(base, EMAIL, PASSWORD);
  [[{ user_id: myUserId }]] = await pool.query('SELECT user_id FROM users WHERE email = ?', [EMAIL]);
  plumber = await loginAs(base, 'demo.plumber@example.com', process.env.DEMO_PASSWORD);
  electrician = await loginAs(base, 'demo.electrician@example.com', process.env.DEMO_PASSWORD);
  otherConsumer = await loginAs(base, 'demo.consumer2@example.com', process.env.DEMO_PASSWORD);
  admin = await loginAs(base, TEST_ADMIN.email, TEST_ADMIN.password);
  [plumberListing, plumberListing2] = await listingOf('demo.plumber@example.com');
  [kashifListing] = await listingOf('demo.acrepair@example.com');
  [[{ provider_id: plumberId }]] = await pool.query(
    "SELECT pp.provider_id FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id WHERE u.email = 'demo.plumber@example.com'");
});

after(async () => {
  const [mine] = await pool.query('SELECT booking_id FROM bookings WHERE consumer_id = ?', [myUserId]);
  const ids = mine.map(b => b.booking_id);
  if (ids.length) {
    await pool.query('DELETE FROM reviews WHERE booking_id IN (?)', [ids]);
    await pool.query('DELETE FROM notifications WHERE related_booking_id IN (?)', [ids]);
    await pool.query('DELETE FROM bookings WHERE booking_id IN (?)', [ids]);
  }
  await pool.query('DELETE FROM users WHERE email = ?', [EMAIL]);
  const conn = await pool.getConnection();
  await recalculateRating(conn, plumberId);   // back to the demo values
  conn.release();
  server.close();
  await pool.end();
});

// --- creating bookings ----------------------------------------------------------
let b1;
test('B1 consumer books an approved provider: pending, provider notified', async () => {
  const r = await api('POST', '/bookings', booking(plumberListing), me);
  assert.equal(r.status, 201);
  b1 = r.body.data;
  assert.equal(b1.status, 'pending');
  assert.equal(b1.provider.phone, null);       // contact details not shared yet
  const notes = (await api('GET', '/notifications', null, plumber)).body.data;
  assert.ok(notes.results.some(n => n.related_booking_id === b1.booking_id && n.type === 'booking_status'));
});

test('B2 booking rules: future time, bookable provider, consumers only, no duplicates', async () => {
  const past = await api('POST', '/bookings', booking(plumberListing2, { preferred_datetime: '2020-01-01T10:00' }), me);
  assert.equal(past.status, 400);
  assert.ok(past.body.error.details.preferred_datetime);
  const tooFar = await api('POST', '/bookings', booking(plumberListing2, { preferred_datetime: inDays(120) }), me);
  assert.equal(tooFar.status, 400);
  const pendingProvider = await api('POST', '/bookings', booking(kashifListing), me);
  assert.equal(pendingProvider.status, 400);   // Kashif is not approved
  assert.ok(pendingProvider.body.error.details.listing_id);
  assert.equal((await api('POST', '/bookings', booking(plumberListing), plumber)).status, 403); // providers cannot book
  const shortAddress = await api('POST', '/bookings', booking(plumberListing2, { service_address: 'Home' }), me);
  assert.equal(shortAddress.status, 400);
  const twice = await api('POST', '/bookings', booking(plumberListing), me);
  assert.equal(twice.status, 409);
  assert.equal(twice.body.error.code, 'ALREADY_BOOKED');
});

test('B3 only the two people in a booking can see it', async () => {
  assert.equal((await api('GET', `/bookings/${b1.booking_id}`, null, me)).status, 200);
  assert.equal((await api('GET', `/provider/bookings/${b1.booking_id}`, null, plumber)).status, 200);
  assert.equal((await api('GET', `/bookings/${b1.booking_id}`, null, otherConsumer)).status, 404);
  assert.equal((await api('GET', `/provider/bookings/${b1.booking_id}`, null, electrician)).status, 404);
  const list = (await api('GET', '/provider/bookings?status=pending', null, plumber)).body.data;
  assert.ok(list.results.some(b => b.booking_id === b1.booking_id));
});

// --- the status steps --------------------------------------------------------------
test('B4 wrong order is refused: cannot complete or review a pending booking', async () => {
  const complete = await api('POST', `/provider/bookings/${b1.booking_id}/complete`, null, plumber);
  assert.equal(complete.status, 409);
  assert.equal(complete.body.error.code, 'INVALID_STATUS');
  const review = await api('POST', `/bookings/${b1.booking_id}/review`, { rating: 5 }, me);
  assert.equal(review.status, 409);
  assert.equal(review.body.error.code, 'NOT_COMPLETED');
  assert.equal((await api('POST', `/provider/bookings/${b1.booking_id}/accept`, null, electrician)).status, 404); // not his booking
});

test('B5 provider accepts: consumer notified, phone numbers now shared', async () => {
  const r = await api('POST', `/provider/bookings/${b1.booking_id}/accept`, null, plumber);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.status, 'accepted');
  assert.equal(r.body.data.consumer.phone, '03007777777');
  const mine = (await api('GET', `/bookings/${b1.booking_id}`, null, me)).body.data;
  assert.equal(mine.provider.phone, '03000000004');
  assert.equal((await api('POST', `/provider/bookings/${b1.booking_id}/accept`, null, plumber)).status, 409); // twice
  const notes = (await api('GET', '/notifications?unread=true', null, me)).body.data;
  assert.ok(notes.results.some(n => /accepted/.test(n.message)));
});

test('B6 start, then the consumer can no longer cancel; then complete', async () => {
  assert.equal((await api('POST', `/provider/bookings/${b1.booking_id}/start`, null, plumber)).body.data.status, 'in_progress');
  assert.equal((await api('POST', `/bookings/${b1.booking_id}/cancel`, {}, me)).status, 409);
  const done = await api('POST', `/provider/bookings/${b1.booking_id}/complete`, null, plumber);
  assert.equal(done.body.data.status, 'completed');
  assert.equal((await api('GET', `/bookings/${b1.booking_id}`, null, me)).body.data.can_review, true);
});

// --- reviews ------------------------------------------------------------------------
let reviewId;
test('B7 review after completion: rating updates; only once; 1 to 5 stars only', async () => {
  assert.equal((await api('POST', `/bookings/${b1.booking_id}/review`, { rating: 6 }, me)).status, 400);
  assert.equal((await api('POST', `/bookings/${b1.booking_id}/review`, { rating: 5 }, otherConsumer)).status, 404); // not her booking
  const r = await api('POST', `/bookings/${b1.booking_id}/review`, { rating: 4, comment: 'Fixed the leak quickly.' }, me);
  assert.equal(r.status, 201);
  reviewId = r.body.data.review.review_id;
  const [[pp]] = await pool.query('SELECT avg_rating, review_count FROM provider_profiles WHERE provider_id = ?', [plumberId]);
  assert.equal(Number(pp.avg_rating), 4);
  assert.equal(pp.review_count, 1);
  const again = await api('POST', `/bookings/${b1.booking_id}/review`, { rating: 1 }, me);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'ALREADY_REVIEWED');
});

test('B8 provider replies once; the public profile shows review and reply', async () => {
  assert.equal((await api('POST', `/provider/reviews/${reviewId}/respond`, { response: 'Thank you!' }, plumber)).status, 200);
  assert.equal((await api('POST', `/provider/reviews/${reviewId}/respond`, { response: 'Again' }, plumber)).status, 409);
  assert.equal((await api('POST', `/provider/reviews/${reviewId}/respond`, { response: 'Not mine' }, electrician)).status, 404);
  const pub = (await api('GET', `/providers/${plumberId}`)).body.data;
  const shown = pub.reviews.find(rv => rv.review_id === reviewId);
  assert.equal(shown.provider_response, 'Thank you!');
  assert.equal(shown.reviewer, 'Test');            // first name only
  assert.equal(pub.avg_rating, 4);
});

test('B9 admin hides the review with a reason: gone from public, rating recalculated, audited; then shown again', async () => {
  assert.equal((await api('POST', `/admin/reviews/${reviewId}/hide`, { reason: 'x' }, admin)).status, 400);
  const hide = await api('POST', `/admin/reviews/${reviewId}/hide`, { reason: 'Contains a phone number, against the rules' }, admin);
  assert.equal(hide.status, 200);
  const pub = (await api('GET', `/providers/${plumberId}`)).body.data;
  assert.equal(pub.reviews.some(rv => rv.review_id === reviewId), false);
  assert.equal(pub.review_count, 0);
  const [[row]] = await pool.query('SELECT is_hidden, hidden_reason FROM reviews WHERE review_id = ?', [reviewId]);
  assert.equal(row.is_hidden, 1);                  // still in the database (history)
  const log = (await api('GET', '/admin/audit-log?target_type=review', null, admin)).body.data.results[0];
  assert.equal(log.action, 'hide_review');
  assert.equal(log.target_id, reviewId);
  assert.equal((await api('POST', `/admin/reviews/${reviewId}/unhide`, null, admin)).status, 200);
  assert.equal((await api('GET', `/providers/${plumberId}`)).body.data.review_count, 1);
});

// --- cancelling ------------------------------------------------------------------------
test('B10 consumer cancels a pending booking; provider must give a reason to cancel', async () => {
  const b2 = (await api('POST', '/bookings', booking(plumberListing2), me)).body.data;
  const c = await api('POST', `/bookings/${b2.booking_id}/cancel`, {}, me);
  assert.equal(c.status, 200);
  assert.equal(c.body.data.cancelled_by, 'consumer');
  const b3 = (await api('POST', '/bookings', booking(plumberListing2), me)).body.data;   // allowed again after cancel
  assert.equal((await api('POST', `/provider/bookings/${b3.booking_id}/cancel`, {}, plumber)).status, 400);
  const p = await api('POST', `/provider/bookings/${b3.booking_id}/cancel`, { reason: 'Not available on that date' }, plumber);
  assert.equal(p.body.data.status, 'cancelled');
  assert.equal(p.body.data.cancel_reason, 'Not available on that date');
});

// --- notifications -----------------------------------------------------------------------
test('B11 notifications: own only, unread count, mark one and all as read', async () => {
  const list = (await api('GET', '/notifications', null, me)).body.data;
  assert.ok(list.unread_count >= 3);
  const first = list.results[0];
  assert.equal((await api('POST', `/notifications/${first.notification_id}/read`, null, otherConsumer)).status, 404);
  assert.equal((await api('POST', `/notifications/${first.notification_id}/read`, null, me)).status, 200);
  const after1 = (await api('GET', '/notifications', null, me)).body.data;
  assert.equal(after1.unread_count, list.unread_count - 1);
  await api('POST', '/notifications/read-all', null, me);
  assert.equal((await api('GET', '/notifications', null, me)).body.data.unread_count, 0);
  assert.equal((await api('GET', '/notifications')).status, 401);
});

// --- admin overview ---------------------------------------------------------------------------
test('B12 admin sees real numbers, all bookings and reviews; others cannot', async () => {
  const stats = (await api('GET', '/admin/stats', null, admin)).body.data;
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM bookings');
  assert.equal(stats.bookings, n);                 // straight from the database
  assert.ok(stats.completed_bookings >= 1);
  assert.equal((await api('GET', '/admin/bookings?status=completed', null, admin)).status, 200);
  assert.ok((await api('GET', '/admin/reviews', null, admin)).body.data.total >= 1);
  assert.equal((await api('GET', '/admin/stats', null, me)).status, 403);
});

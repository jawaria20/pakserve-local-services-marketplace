// backend/src/validators/booking.validators.js
// Input rules for bookings, reviews and notifications.

const { body, param, query } = require('express-validator');

const id = [param('id').isInt({ min: 1 }).withMessage('Id must be a positive number').toInt()];

const paging = [
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('page must be 1 or more').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1 to 100').toInt()
];

const STATUSES = ['pending', 'accepted', 'in_progress', 'completed', 'cancelled'];
const list = [
  ...paging,
  query('status').optional({ values: 'falsy' }).isIn(STATUSES).withMessage(`status must be one of: ${STATUSES.join(', ')}`)
];

// "2026-12-20T10:30" (what a date-time box in a form sends).
// Must be in the future and at most 90 days ahead. Stored as written,
// in Pakistan time, as "2026-12-20 10:30:00".
const preferredDatetime = body('preferred_datetime')
  .matches(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/).withMessage('Choose a date and time')
  .bail()
  .custom((value) => {
    const when = new Date(value.replace(' ', 'T'));
    if (Number.isNaN(when.getTime())) throw new Error('Choose a valid date and time');
    const now = Date.now();
    if (when.getTime() <= now + 30 * 60 * 1000) throw new Error('Choose a time at least 30 minutes from now');
    if (when.getTime() > now + 90 * 24 * 60 * 60 * 1000) throw new Error('Choose a date within the next 90 days');
    return true;
  })
  .customSanitizer((value) => {
    const [date, time] = value.replace('T', ' ').split(' ');
    return `${date} ${time.length === 5 ? `${time}:00` : time}`;
  });

const create = [
  body('listing_id').isInt({ min: 1 }).withMessage('Choose a service').toInt(),
  preferredDatetime,
  body('service_address').isString().withMessage('Enter the address').trim()
    .isLength({ min: 10, max: 255 }).withMessage('Address must be 10 to 255 characters'),
  body('job_description').optional({ values: 'null' }).isString().trim()
    .isLength({ max: 1000 }).withMessage('Job details must be at most 1000 characters'),
  // Optional: the price is agreed with the provider; the customer may say their budget
  body('budget').optional({ values: 'null' }).isInt({ min: 0, max: 10000000 })
    .withMessage('Budget must be a whole number of rupees (0 to 10,000,000)').toInt()
];

const optionalReason = body('reason').optional({ values: 'falsy' }).isString().trim()
  .isLength({ max: 255 }).withMessage('Reason must be at most 255 characters');
const requiredReason = body('reason').isString().withMessage('Give a reason').trim()
  .isLength({ min: 10, max: 255 }).withMessage('The reason must be 10 to 255 characters');

const review = [
  ...id,
  body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be 1 to 5 stars').toInt(),
  body('comment').optional({ values: 'null' }).isString().trim()
    .isLength({ max: 500 }).withMessage('Comment must be at most 500 characters')
];

const respond = [
  ...id,
  body('response').isString().withMessage('Write a reply').trim()
    .isLength({ min: 2, max: 500 }).withMessage('Reply must be 2 to 500 characters')
];

module.exports = {
  id, list, create, review, respond, paging,
  consumerCancel: [...id, optionalReason],
  providerCancel: [...id, requiredReason],
  hideReview: [...id, requiredReason],
  notifications: [...paging, query('unread').optional({ values: 'falsy' }).isIn(['true', 'false']).withMessage('unread must be true or false')],
  adminReviews: [...paging, query('hidden').optional({ values: 'falsy' }).isIn(['true', 'false']).withMessage('hidden must be true or false')],
  auditLog: [...paging, query('target_type').optional({ values: 'falsy' })
    .isIn(['user', 'provider', 'listing', 'review', 'category']).withMessage('Unknown target type')]
};

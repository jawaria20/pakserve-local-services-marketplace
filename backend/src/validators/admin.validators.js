// backend/src/validators/admin.validators.js

const { body, param, query } = require('express-validator');

const id = [param('id').isInt({ min: 1 }).withMessage('Id must be a positive number').toInt()];

const paging = [
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('page must be 1 or more').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1 to 100').toInt(),
  query('q').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('Search text is too long')
];

const listProviders = [
  ...paging,
  query('status').optional({ values: 'falsy' }).isIn(['pending', 'approved', 'rejected'])
    .withMessage('status must be pending, approved or rejected')
];

const listUsers = [
  ...paging,
  query('role').optional({ values: 'falsy' }).isIn(['consumer', 'provider', 'admin']).withMessage('role must be consumer, provider or admin'),
  query('active').optional({ values: 'falsy' }).isIn(['true', 'false']).withMessage('active must be true or false')
];

const reason = (required) => {
  const chain = body('reason');
  return (required ? chain : chain.optional({ values: 'falsy' }))
    .isString().withMessage('Give a reason').trim()
    .isLength({ min: 10, max: 255 }).withMessage('The reason must be 10 to 255 characters');
};

const listReports = [query('status').optional({ values: 'falsy' }).isIn(['open', 'resolved']).withMessage('status must be open or resolved')];
const resolveReport = [
  param('id').isInt({ min: 1 }).withMessage('Report id must be a positive number').toInt(),
  body('note').optional({ values: 'null' }).isString().trim().isLength({ max: 200 }).withMessage('Note must be at most 200 characters')
];

const LISTING_STATUSES = ['live', 'off', 'hidden'];
const listListings = [
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('page must be 1 or more').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1 to 100').toInt(),
  query('status').optional({ values: 'falsy' }).isIn(LISTING_STATUSES).withMessage(`status must be one of: ${LISTING_STATUSES.join(', ')}`),
  query('q').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('Search text is too long')
];
const hideListing = [
  param('id').isInt({ min: 1 }).withMessage('Id must be a positive number').toInt(),
  body('reason').isString().withMessage('Write a reason').trim().isLength({ min: 10, max: 255 }).withMessage('The reason must be 10 to 255 characters')
];

const listPayments = [
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('page must be 1 or more').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1 to 100').toInt(),
  query('status').optional({ values: 'falsy' }).isIn(['requested', 'paid', 'cancelled']).withMessage('status must be requested, paid or cancelled')
];

module.exports = {
  listPayments, listListings, hideListing,
  id, listProviders, listUsers,
  reject: [...id, reason(true)],
  suspend: [...id, reason(true)],
  reactivate: [...id, reason(false)], listReports, resolveReport };

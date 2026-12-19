// backend/src/validators/search.validators.js
// Rules for search addresses (values come from the URL: ?city=...&page=2)

const { body, param, query } = require('express-validator');
const { CITIES } = require('../config/cities');
const { SORTS } = require('../services/search.service');

const search = [
  query('category').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('category must be a category id').toInt(),
  query('city').optional({ values: 'falsy' }).isIn(CITIES).withMessage('Choose a city from the list'),
  query('q').optional({ values: 'falsy' }).isString().trim()
    .isLength({ max: 100 }).withMessage('Search text must be at most 100 characters'),
  query('sort').optional({ values: 'falsy' }).isIn(Object.keys(SORTS))
    .withMessage(`sort must be one of: ${Object.keys(SORTS).join(', ')}`),
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('page must be 1 or more').toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('limit must be 1 to 50').toInt()
];

const providerId = [param('id').isInt({ min: 1 }).withMessage('Provider id must be a positive number').toInt()];

const REPORT_REASONS = ['fake_profile', 'wrong_information', 'rude_or_unsafe', 'spam', 'other'];
const report = [
  param('id').isInt({ min: 1 }).withMessage('Provider id must be a positive number').toInt(),
  body('reason').isIn(REPORT_REASONS).withMessage(`Choose a reason: ${REPORT_REASONS.join(', ')}`),
  body('details').optional({ values: 'null' }).isString().trim()
    .isLength({ max: 500 }).withMessage('Details must be at most 500 characters')
];
const skills = [query('category_id').optional().isInt({ min: 1 }).withMessage('category_id must be a positive number').toInt()];

module.exports = { search, providerId, report, skills };

// backend/src/validators/provider.validators.js
// Input rules for a provider's own profile, services, areas and listings.

const { body, param } = require('express-validator');
const { CITIES } = require('../config/cities');

const optionalText = (field, max, label) => body(field).optional({ values: 'null' })
  .isString().withMessage(`${label} must be text`).trim()
  .isLength({ max }).withMessage(`${label} must be at most ${max} characters`);

const price = (field, optional) => {
  const chain = body(field);
  return (optional ? chain.optional() : chain)
    .isInt({ min: 0, max: 10000000 }).withMessage('Enter a price in whole rupees (0 to 10,000,000)')
    .toInt();
};

const updateProfile = [
  body('experience_years').optional().isInt({ min: 0, max: 60 })
    .withMessage('Experience must be a whole number from 0 to 60').toInt(),
  optionalText('description', 2000, 'Description'),
  optionalText('availability', 255, 'Availability'),
  body().custom(b => ['experience_years', 'description', 'availability'].some(k => b && b[k] !== undefined))
    .withMessage('Send at least one of: experience_years, description, availability')
];

const setCategories = [
  body('category_ids').isArray({ min: 1, max: 10 }).withMessage('Choose 1 to 10 services'),
  body('category_ids.*').isInt({ min: 1 }).withMessage('Each service must be a category id').toInt(),
  body('primary_id').isInt({ min: 1 }).withMessage('Choose your primary service').toInt()
];

const setServiceAreas = [
  body('cities').isArray({ min: 1, max: 10 }).withMessage('Choose 1 to 10 cities'),
  body('cities.*').isIn(CITIES).withMessage('Choose cities from the list')
];

const listingId = [param('id').isInt({ min: 1 }).withMessage('Listing id must be a positive number').toInt()];

const createListing = [
  body('category_id').isInt({ min: 1 }).withMessage('Choose a service').toInt(),
  body('title').isString().withMessage('Enter a title').trim()
    .isLength({ min: 5, max: 120 }).withMessage('Title must be 5 to 120 characters'),
  optionalText('description', 2000, 'Description'),
  price('price_min', false),
  price('price_max', false),
  optionalText('duration_estimate', 50, 'Duration')
];

const updateListing = [
  ...listingId,
  body('category_id').optional().isInt({ min: 1 }).withMessage('Choose a service').toInt(),
  body('title').optional().isString().withMessage('Enter a title').trim()
    .isLength({ min: 5, max: 120 }).withMessage('Title must be 5 to 120 characters'),
  optionalText('description', 2000, 'Description'),
  price('price_min', true),
  price('price_max', true),
  optionalText('duration_estimate', 50, 'Duration'),
  body('is_active').optional().isBoolean({ strict: true }).withMessage('is_active must be true or false')
];

const photoId = [param('id').isInt({ min: 1 }).withMessage('Photo id must be a positive number').toInt()];
const photoCaption = [optionalText('caption', 150, 'Caption')];

module.exports = {
  updateProfile, setCategories, setServiceAreas, listingId, createListing, updateListing, photoId, photoCaption
};

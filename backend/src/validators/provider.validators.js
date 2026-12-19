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

const LANGUAGES = ['Urdu', 'English', 'Punjabi', 'Saraiki', 'Sindhi', 'Pashto', 'Balochi'];
const PROFILE_KEYS = ['experience_years', 'description', 'availability', 'show_online', 'service_mode', 'has_shop',
  'shop_name', 'shop_area', 'visit_fee', 'warranty_days', 'emergency_service', 'languages', 'other_skills', 'price_negotiable'];
const yesNo = (field) => body(field).optional().isBoolean({ strict: true }).withMessage(`${field} must be true or false`);

const updateProfile = [
  body('experience_years').optional().isInt({ min: 0, max: 60 })
    .withMessage('Experience must be a whole number from 0 to 60').toInt(),
  optionalText('description', 2000, 'Description'),
  optionalText('availability', 255, 'Availability'),
  yesNo('show_online'), yesNo('has_shop'), yesNo('emergency_service'), yesNo('price_negotiable'),
  body('service_mode').optional().isIn(['home', 'shop', 'both']).withMessage('Choose home visits, at my shop, or both'),
  optionalText('shop_name', 100, 'Shop name'),
  optionalText('shop_area', 150, 'Shop area'),
  body('visit_fee').optional({ values: 'null' }).isInt({ min: 0, max: 100000 })
    .withMessage('Visit fee must be 0 to 100,000 rupees (0 means a free visit)').toInt(),
  body('warranty_days').optional({ values: 'null' }).isInt({ min: 0, max: 365 })
    .withMessage('Warranty must be 0 to 365 days').toInt(),
  body('languages').optional().isArray({ max: LANGUAGES.length }).withMessage('Languages must be a list'),
  body('languages.*').isIn(LANGUAGES).withMessage(`Choose languages from: ${LANGUAGES.join(', ')}`),
  optionalText('other_skills', 255, 'Other skills'),
  body().custom(b => PROFILE_KEYS.some(k => b && b[k] !== undefined))
    .withMessage('Send at least one profile field to change')
];

// Weekly hours: [{ day: 1-7, open: "09:00", close: "20:00" }], an empty list = no hours set
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const setHours = [
  body('hours').isArray({ max: 7 }).withMessage('Send up to 7 days of hours'),
  body('hours.*.day').isInt({ min: 1, max: 7 }).withMessage('Day must be 1 (Monday) to 7 (Sunday)').toInt(),
  body('hours.*.open').matches(TIME).withMessage('Opening time must look like 09:00'),
  body('hours.*.close').matches(TIME).withMessage('Closing time must look like 20:00')
];

const setSkills = [
  body('skill_ids').isArray({ max: 40 }).withMessage('Choose up to 40 skills'),
  body('skill_ids.*').isInt({ min: 1 }).withMessage('Each skill must be a skill id').toInt()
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
const photoCaption = [
  optionalText('caption', 150, 'Caption'),
  body('photo_type').optional().isIn(['work', 'shop']).withMessage('Photo type must be work or shop')
];

module.exports = {
  updateProfile, setCategories, setServiceAreas, listingId, createListing, updateListing, photoId, photoCaption,
  setHours, setSkills, LANGUAGES
};

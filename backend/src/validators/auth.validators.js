// backend/src/validators/auth.validators.js
// Input rules for every authentication request (express-validator).
// The database has its own CHECK rules too; checking here first gives
// users clear messages instead of database errors.

const { body } = require('express-validator');
const { CITIES } = require('../config/cities');

const email = () => body('email')
  .trim().isEmail().withMessage('Enter a valid email address')
  .isLength({ max: 150 }).withMessage('Email is too long')
  .normalizeEmail({ gmail_remove_dots: false, gmail_remove_subaddress: false });

// bcrypt reads at most 72 bytes, so passwords are capped at 64 characters
const newPassword = (field = 'password') => body(field)
  .isString().withMessage('Enter a password')
  .isLength({ min: 8, max: 64 }).withMessage('Password must be 8 to 64 characters')
  .matches(/[A-Za-z]/).withMessage('Password must contain at least one letter')
  .matches(/[0-9]/).withMessage('Password must contain at least one number');

const userFields = [
  body('full_name').trim()
    .isLength({ min: 3, max: 100 }).withMessage('Full name must be 3 to 100 characters'),
  email(),
  newPassword(),
  body('phone').trim()
    .matches(/^03[0-9]{9}$/).withMessage('Phone must look like 03001234567'),
  body('city').trim()
    .isIn(CITIES).withMessage('Choose a city from the list')
];

const registerConsumer = userFields;

const registerProvider = [
  ...userFields,
  body('cnic').trim()
    .matches(/^[0-9]{5}-[0-9]{7}-[0-9]$/).withMessage('CNIC must look like 31202-1234567-1'),
  body('experience_years')
    .isInt({ min: 0, max: 60 }).withMessage('Experience must be a whole number from 0 to 60')
    .toInt(),
  body('description').optional({ values: 'falsy' }).trim()
    .isLength({ max: 2000 }).withMessage('Description must be at most 2000 characters')
];

const login = [
  email(),
  body('password').isString().notEmpty().withMessage('Enter your password')
    .isLength({ max: 64 }).withMessage('Email or password is incorrect')
];

const tokenOnly = [
  body('token').isString().matches(/^[0-9a-f]{64}$/).withMessage('This link is not valid')
];

const emailOnly = [email()];

const resetPassword = [...tokenOnly, newPassword()];

const updateMe = [
  body('full_name').optional().isString().trim()
    .isLength({ min: 3, max: 100 }).withMessage('Full name must be 3 to 100 characters'),
  body('phone').optional().isString().trim()
    .matches(/^03[0-9]{9}$/).withMessage('Phone must look like 03001234567'),
  body('city').optional().isString().trim()
    .isIn(CITIES).withMessage('Choose a city from the list'),
  body().custom(b => b && ['full_name', 'phone', 'city'].some(k => b[k] !== undefined))
    .withMessage('Send at least one of: full_name, phone, city')
];

const changePassword = [
  body('current_password').isString().notEmpty().withMessage('Enter your current password')
    .isLength({ max: 64 }).withMessage('Current password is not correct'),
  newPassword('new_password')
];

module.exports = { updateMe, changePassword, registerConsumer, registerProvider, login, tokenOnly, emailOnly, resetPassword };

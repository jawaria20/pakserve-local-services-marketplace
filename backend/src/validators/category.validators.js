// backend/src/validators/category.validators.js
// Input rules for category requests.

const { body, param } = require('express-validator');

const idParam = [param('id').isInt({ min: 1 }).withMessage('Category id must be a positive number').toInt()];

const name = (optional) => {
  const chain = body('name');
  return (optional ? chain.optional() : chain)
    .isString().withMessage('Enter a name').trim()
    .isLength({ min: 2, max: 80 }).withMessage('Name must be 2 to 80 characters');
};

// An icon is a short key the website maps to a picture, e.g. "wrench"
const icon = body('icon').optional({ values: 'null' })
  .isString().trim().matches(/^[a-z0-9-]{1,50}$/).withMessage('Icon must be a short key like "wrench" (a-z, 0-9, -)');

const create = [
  name(false),
  body('parent_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('parent_id must be a category id').toInt(),
  icon
];

const update = [
  ...idParam,
  name(true),
  icon,
  body('is_active').optional().isBoolean({ strict: true }).withMessage('is_active must be true or false'),
  body('reason').optional().isString().trim().isLength({ max: 255 }).withMessage('Reason must be at most 255 characters'),
  body().custom(b => ['name', 'icon', 'is_active'].some(k => b && b[k] !== undefined))
    .withMessage('Send at least one of: name, icon, is_active')
];

module.exports = { idParam, create, update };

// backend/src/middleware/validate.js
// Runs after express-validator checks. If any check failed, stops the
// request with 400 and a list of the wrong fields:
//   { "code": "VALIDATION_ERROR", "details": { "email": "Enter a valid email address" } }

const { validationResult } = require('express-validator');
const AppError = require('../utils/AppError');

function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  const details = {};
  for (const error of result.array()) {
    if (!details[error.path]) details[error.path] = error.msg; // first message per field
  }
  next(new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', details));
}

module.exports = validate;

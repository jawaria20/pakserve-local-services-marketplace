// backend/src/middleware/notFound.js
// Runs when no API route matched: answers with a JSON 404.

const AppError = require('../utils/AppError');

function notFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', `No API route for ${req.method} ${req.originalUrl}`));
}

module.exports = notFound;

// backend/src/utils/AppError.js
// An error we create on purpose, with an HTTP status and a short code.
// Example: throw new AppError(404, 'NOT_FOUND', 'Provider not found');
// The central error handler turns it into a clean JSON response.

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;   // HTTP status, e.g. 400, 401, 403, 404, 409
    this.code = code;       // short machine-readable code, e.g. 'VALIDATION_ERROR'
    this.details = details; // optional extra info, e.g. which fields are wrong
  }
}

module.exports = AppError;

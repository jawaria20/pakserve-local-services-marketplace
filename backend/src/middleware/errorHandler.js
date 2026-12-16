// backend/src/middleware/errorHandler.js
// The ONE place where every error becomes a JSON response:
//   { "success": false, "error": { "code": "...", "message": "..." } }
// Express knows this is an error handler because it has 4 parameters.

function errorHandler(err, req, res, next) {
  // Broken JSON in the request body (sent by express.json)
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_JSON', message: 'The request body is not valid JSON.' }
    });
  }

  // Request body bigger than the allowed limit
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      error: { code: 'BODY_TOO_LARGE', message: 'The request body is too large.' }
    });
  }

  // Upload problems found by multer (file too big, too many files, ...)
  if (err.name === 'MulterError') {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({
      success: false,
      error: {
        code: tooBig ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR',
        message: tooBig ? 'The image must be 2 MB or smaller.' : 'Upload one image in the field named "image".'
      }
    });
  }

  // Errors we raised on purpose with AppError
  if (err.status && err.code) {
    const error = { code: err.code, message: err.message };
    if (err.details) error.details = err.details;
    return res.status(err.status).json({ success: false, error });
  }

  // Anything else is a bug or a failure (e.g. database down).
  // Log the full error for us, but never show its details to users:
  // they could reveal SQL, table names or file paths.
  console.error(err);
  return res.status(500).json({
    success: false,
    error: { code: 'SERVER_ERROR', message: 'Something went wrong. Please try again later.' }
  });
}

module.exports = errorHandler;

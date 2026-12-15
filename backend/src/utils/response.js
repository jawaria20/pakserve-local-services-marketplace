// backend/src/utils/response.js
// One shape for every successful API response:
//   { "success": true, "message": "...", "data": { ... } }
// (Errors use the shape in middleware/errorHandler.js.)

function sendSuccess(res, data = null, status = 200, message) {
  const body = { success: true };
  if (message) body.message = message;
  body.data = data;
  return res.status(status).json(body);
}

module.exports = { sendSuccess };

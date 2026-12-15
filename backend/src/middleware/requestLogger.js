// backend/src/middleware/requestLogger.js
// Prints one line per request when the response is finished, e.g.
//   GET /api/health 200 4 ms
// Bodies are never printed, so passwords never reach the log.

function requestLogger(req, res, next) {
  if (process.env.NODE_ENV === 'test') return next(); // keep test output clean
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(0)} ms`);
  });
  next();
}

module.exports = requestLogger;

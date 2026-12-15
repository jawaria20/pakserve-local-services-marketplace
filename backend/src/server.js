// backend/src/server.js
// Starts PakServe: checks the database, then listens for requests.
// Run with: npm run dev  (restarts on save)  or  npm start

const app = require('./app');
const pool = require('./config/db');

const PORT = Number(process.env.PORT) || 5000;

async function start() {
  // Fail fast: if MySQL is unreachable, say so clearly and stop.
  try {
    await pool.query('SELECT 1');
    console.log(`Database connected (${process.env.DB_NAME} as ${process.env.DB_USER})`);
  } catch (err) {
    console.error('Cannot connect to the database:', err.code, '-', err.message);
    console.error('Check that MySQL is running and backend/.env is correct.');
    process.exit(1);
  }

  const server = app.listen(PORT, () => {
    console.log(`PakServe running on http://localhost:${PORT} (${process.env.NODE_ENV || 'development'})`);
  });

  // Clean shutdown on Ctrl+C: stop taking requests, close database connections.
  const shutdown = () => {
    console.log('Shutting down...');
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start();

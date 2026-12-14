// backend/scripts/test-db.js
// Checks that the backend can log in to MySQL as pakserve_app.
// Run with: npm run db:test

const pool = require('../src/config/db');

async function main() {
  try {
    const [rows] = await pool.query(
      'SELECT CURRENT_USER() AS user, DATABASE() AS db, VERSION() AS version'
    );
    console.log('Connected to MySQL');
    console.log(rows[0]);

    const [result] = await pool.query(
      'SELECT COUNT(*) AS total FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?',
      [process.env.DB_NAME]
    );
    console.log(`Tables visible in ${process.env.DB_NAME}: ${result[0].total}`);
  } catch (err) {
    console.error('Database connection failed:', err.code, '-', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end(); // close the pool so the script can finish
  }
}

main();
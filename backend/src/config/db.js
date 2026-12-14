// backend/src/config/db.js
// One shared "pool" of MySQL connections for the whole backend.
// Every file that needs the database imports this pool.

const mysql = require('mysql2/promise');

// Stop early with a clear message if .env is incomplete.
const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
for (const name of required) {
  if (!process.env[name]) {
    throw new Error(`Missing ${name} in backend/.env`);
  }
}

// Is MySQL running on this same computer?
const isLocal = ['localhost', '127.0.0.1'].includes(process.env.DB_HOST);

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true, // wait if all connections are busy
  connectionLimit: 10,      // at most 10 open connections
  dateStrings: true,        // return DATETIME as text, exactly as stored

  // MySQL 8.4 logs in with caching_sha2_password. On the first login it
  // sends its public key. That is safe only when the connection never
  // leaves this computer, so we allow it for a local MySQL only.
  // A live (remote) database will use an encrypted TLS connection instead.
  allowPublicKeyRetrieval: isLocal
});

module.exports = pool;
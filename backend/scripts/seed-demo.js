// backend/scripts/seed-demo.js
// Loads the FICTIONAL demo accounts from database/demo-data.sql.
// Run with: npm run seed:demo
//
// Safety rules:
//  1. Refuses to run when NODE_ENV=production (never demo data on the live site).
//  2. Needs DEMO_PASSWORD in backend/.env (at least 12 characters).
//  3. Needs the categories from seed.sql.
//  4. Refuses if demo accounts already exist (no duplicates).
//  5. Everything is saved in one transaction: all or nothing.
// The password is hashed here, in memory. No password or hash is written to any file.

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const BCRYPT_COST = 12; // how slow (and safe) each hash is: 2^12 rounds
const DEMO_FILE = path.join(__dirname, '..', '..', 'database', 'demo-data.sql');

// Rows demo-data.sql must ADD. A typo in a name in that file would
// make a JOIN find nothing and silently skip a row, so we count every
// table before saving. If you change demo-data.sql, update these.
const EXPECTED = {
  users: 8,
  provider_profiles: 6,
  provider_categories: 10,
  provider_service_areas: 7,
  service_listings: 8
};

// Count the rows in each table listed in EXPECTED.
// (Table names come from our own list above, never from user input.)
async function countRows(conn) {
  const counts = {};
  for (const table of Object.keys(EXPECTED)) {
    const [[row]] = await conn.query(`SELECT COUNT(*) AS total FROM ${table}`);
    counts[table] = row.total;
  }
  return counts;
}

async function main() {
  // --- Rule 1: never on the live site -------------------------------
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to load demo data: NODE_ENV is production.');
  }

  // --- Rule 2: a strong demo password -------------------------------
  const demoPassword = process.env.DEMO_PASSWORD;
  if (!demoPassword || demoPassword.length < 12) {
    throw new Error('Set DEMO_PASSWORD in backend/.env (at least 12 characters).');
  }

  const sql = fs.readFileSync(DEMO_FILE, 'utf8');

  // This script needs to run a whole .sql file at once
  // (multipleStatements). The app's shared pool keeps that switched
  // OFF, because it makes SQL injection more dangerous. So the script
  // opens its own short-lived connection instead of using the pool.
  const isLocal = ['localhost', '127.0.0.1'].includes(process.env.DB_HOST);
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    multipleStatements: true,
    allowPublicKeyRetrieval: isLocal
  });

  try {
    // --- Rule 3: categories must be loaded first --------------------
    const [[cat]] = await conn.query('SELECT COUNT(*) AS total FROM categories');
    if (cat.total === 0) {
      throw new Error('No categories found. Run database/seed.sql first.');
    }

    // --- Rule 4: do not load twice ----------------------------------
    const [[demo]] = await conn.query(
      "SELECT COUNT(*) AS total FROM users WHERE email LIKE '%@example.com'"
    );
    if (demo.total > 0) {
      throw new Error(`Demo data is already loaded (${demo.total} demo users). Nothing was changed.`);
    }

    console.log('Hashing the demo password (takes a moment)...');
    const hash = await bcrypt.hash(demoPassword, BCRYPT_COST);

    // --- Rule 5: one transaction ------------------------------------
    await conn.beginTransaction();
    try {
      const before = await countRows(conn);
      await conn.query('SET @demo_hash = ?', [hash]); // placeholder: safe
      await conn.query(sql);
      const after = await countRows(conn);

      // Check what this run added, table by table, before saving anything
      for (const [table, expected] of Object.entries(EXPECTED)) {
        const added = after[table] - before[table];
        if (added !== expected) {
          throw new Error(`${table}: added ${added} rows, expected ${expected}. Check database/demo-data.sql for a typo.`);
        }
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback(); // undo everything from this run
      throw err;
    } finally {
      await conn.query('SET @demo_hash = NULL'); // forget the hash
    }

    // --- Summary ----------------------------------------------------
    const [roles] = await conn.query(
      "SELECT role, COUNT(*) AS total FROM users WHERE email LIKE '%@example.com' GROUP BY role ORDER BY role"
    );
    const [statuses] = await conn.query(
      'SELECT status, COUNT(*) AS total FROM provider_profiles GROUP BY status ORDER BY status'
    );
    const [[listings]] = await conn.query('SELECT COUNT(*) AS total FROM service_listings');

    console.log('Demo data loaded.');
    console.log('Demo users by role:', roles.map(r => `${r.role} ${r.total}`).join(', '));
    console.log('Providers by status:', statuses.map(s => `${s.status} ${s.total}`).join(', '));
    console.log('Service listings:', listings.total);
  } finally {
    await conn.end();
  }
}

main().catch(err => {
  console.error('Demo data NOT loaded:', err.message);
  process.exitCode = 1;
});
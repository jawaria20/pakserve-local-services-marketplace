// backend/scripts/test-rules.js
// Module 1, Step 6: business-rule tests on the real database.
// Run with: npm run db:rules
//
// Each test tries something the database must ALLOW or REFUSE.
// Every test runs inside its own transaction that is always ROLLED
// BACK, so the database is left exactly as it was.
// (Rolled-back inserts still use up some AUTO_INCREMENT numbers.
//  That only means future ids skip a few numbers. It is harmless.)
//
// Connects as pakserve_app, the same limited user the app will use,
// so the permission tests check the app's real rights.
// Needs: schema.sql, seed.sql and the demo data (npm run seed:demo).

const pool = require('../src/config/db');

// MySQL error codes we expect
const DUPLICATE   = 'ER_DUP_ENTRY';                 // UNIQUE / PRIMARY KEY
const CHECK_RULE  = 'ER_CHECK_CONSTRAINT_VIOLATED'; // CHECK constraint
const BAD_FK      = 'ER_NO_REFERENCED_ROW_2';       // FK points to nothing
const IN_USE      = 'ER_ROW_IS_REFERENCED_2';       // RESTRICT blocked a delete
const BAD_ENUM    = 'WARN_DATA_TRUNCATED';          // value not in ENUM list
const NO_RIGHTS   = 'ER_TABLEACCESS_DENIED_ERROR';  // permission denied
const OK          = 'OK';                           // must succeed

// ---------------------------------------------------------------------
// Helpers used by the tests
// ---------------------------------------------------------------------
async function id(conn, sql, params) {
  const [rows] = await conn.query(sql, params);
  if (!rows.length) throw new Error(`Test data missing for: ${sql} ${params}`);
  return Object.values(rows[0])[0];
}
const userId     = (c, email) => id(c, 'SELECT user_id FROM users WHERE email = ?', [email]);
const providerId = (c, email) => id(c,
  'SELECT pp.provider_id FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id WHERE u.email = ?', [email]);
const listingOf  = (c, provider) => id(c,
  'SELECT listing_id FROM service_listings WHERE provider_id = ? ORDER BY listing_id LIMIT 1', [provider]);
const categoryId = (c, name) => id(c,
  'SELECT category_id FROM categories WHERE name = ?', [name]);

// Creates a booking from Ayesha to the plumber and returns its ids
async function makeBooking(c, status = 'pending') {
  const consumer = await userId(c, 'demo.consumer1@example.com');
  const provider = await providerId(c, 'demo.plumber@example.com');
  const listing  = await listingOf(c, provider);
  const [r] = await c.query(
    `INSERT INTO bookings (consumer_id, listing_id, provider_id, preferred_datetime, service_address, status)
     VALUES (?, ?, ?, '2026-12-30 10:00:00', 'House 1, Street 2, Bahawalpur (test)', ?)`,
    [consumer, listing, provider, status]);
  return { booking: r.insertId, consumer, provider, listing };
}

// Creates a temporary admin (rolled back with the test)
async function makeAdmin(c) {
  const [r] = await c.query(
    `INSERT INTO users (full_name, email, password_hash, phone, role, city)
     VALUES ('Test Admin', 'rules.admin@example.test', 'not-a-real-hash', '03000000090', 'admin', 'Bahawalpur')`);
  return r.insertId;
}

// ---------------------------------------------------------------------
// The tests
// ---------------------------------------------------------------------
const tests = [
  // --- users ---------------------------------------------------------
  { id: 'R1', name: 'Duplicate email, different capital letters', expect: DUPLICATE,
    run: c => c.query(`INSERT INTO users (full_name, email, password_hash, phone, city)
                       VALUES ('Copy', 'DEMO.Consumer1@Example.com', 'x', '03000000091', 'Multan')`) },
  { id: 'R2', name: 'Phone not in 03XXXXXXXXX format', expect: CHECK_RULE,
    run: c => c.query(`INSERT INTO users (full_name, email, password_hash, phone, city)
                       VALUES ('Bad Phone', 'rules.phone@example.test', 'x', '+923001234567', 'Multan')`) },
  { id: 'R3', name: 'Role that does not exist', expect: BAD_ENUM,
    run: c => c.query(`INSERT INTO users (full_name, email, password_hash, phone, role, city)
                       VALUES ('Bad Role', 'rules.role@example.test', 'x', '03000000092', 'superuser', 'Multan')`) },

  // --- provider profiles ---------------------------------------------
  { id: 'R4', name: 'CNIC in the wrong format', expect: CHECK_RULE,
    run: async c => c.query('UPDATE provider_profiles SET cnic = ? WHERE provider_id = ?',
                            ['1234512345671', await providerId(c, 'demo.tutor@example.com')]) },
  { id: 'R5', name: 'Same CNIC on two providers', expect: DUPLICATE,
    run: async c => c.query('UPDATE provider_profiles SET cnic = ? WHERE provider_id = ?',
                            ['00000-0000001-0', await providerId(c, 'demo.tutor@example.com')]) },
  { id: 'R6', name: "Provider status 'suspended' (not allowed)", expect: BAD_ENUM,
    run: async c => c.query("UPDATE provider_profiles SET status = 'suspended' WHERE provider_id = ?",
                            [await providerId(c, 'demo.tutor@example.com')]) },
  { id: 'R7', name: 'Rejected without a reason', expect: CHECK_RULE,
    run: async c => c.query("UPDATE provider_profiles SET status = 'rejected', rejection_reason = NULL WHERE provider_id = ?",
                            [await providerId(c, 'demo.acrepair@example.com')]) },
  { id: 'R8', name: 'Rejected with a reason', expect: OK,
    run: async c => c.query("UPDATE provider_profiles SET status = 'rejected', rejection_reason = 'Test reason' WHERE provider_id = ?",
                            [await providerId(c, 'demo.acrepair@example.com')]) },

  // --- provider categories, areas, portfolio -------------------------
  { id: 'R9', name: 'Provider category that does not exist (invalid FK)', expect: BAD_FK,
    run: async c => c.query('INSERT INTO provider_categories (provider_id, category_id) VALUES (?, 999999)',
                            [await providerId(c, 'demo.tutor@example.com')]) },
  { id: 'R10', name: 'Same category added twice', expect: DUPLICATE,
    run: async c => c.query('INSERT INTO provider_categories (provider_id, category_id) VALUES (?, ?)',
                            [await providerId(c, 'demo.plumber@example.com'), await categoryId(c, 'Plumber')]) },
  { id: 'R11', name: 'Second primary category (D2)', expect: DUPLICATE,
    run: async c => c.query('INSERT INTO provider_categories (provider_id, category_id, is_primary) VALUES (?, ?, TRUE)',
                            [await providerId(c, 'demo.plumber@example.com'), await categoryId(c, 'Drain & Sewer Cleaning')]) },
  { id: 'R12', name: 'Extra non-primary category', expect: OK,
    run: async c => c.query('INSERT INTO provider_categories (provider_id, category_id, is_primary) VALUES (?, ?, FALSE)',
                            [await providerId(c, 'demo.plumber@example.com'), await categoryId(c, 'Drain & Sewer Cleaning')]) },
  { id: 'R13', name: 'Same city added twice to service areas', expect: DUPLICATE,
    run: async c => c.query("INSERT INTO provider_service_areas (provider_id, city) VALUES (?, 'Multan')",
                            [await providerId(c, 'demo.plumber@example.com')]) },
  { id: 'R14', name: '11 portfolio photos: database allows; backend limits to 10 in Module 5 (D3)', expect: OK,
    run: async c => {
      const p = await providerId(c, 'demo.electrician@example.com');
      for (let i = 1; i <= 11; i++) {
        await c.query('INSERT INTO provider_portfolio (provider_id, file_path) VALUES (?, ?)', [p, `test/photo-${i}.jpg`]);
      }
    } },

  // --- listings --------------------------------------------------------
  { id: 'R15', name: 'Maximum price lower than minimum price', expect: CHECK_RULE,
    run: async c => c.query(`INSERT INTO service_listings (provider_id, category_id, title, price_min, price_max)
                             VALUES (?, ?, 'Bad price', 5000, 1000)`,
                            [await providerId(c, 'demo.plumber@example.com'), await categoryId(c, 'Plumber')]) },

  // --- bookings --------------------------------------------------------
  { id: 'R16', name: 'Valid booking', expect: OK, run: c => makeBooking(c) },
  { id: 'R17', name: "Booking a listing that belongs to another provider (D5)", expect: BAD_FK,
    run: async c => {
      const consumer = await userId(c, 'demo.consumer1@example.com');
      const plumber  = await providerId(c, 'demo.plumber@example.com');
      const tutor    = await providerId(c, 'demo.tutor@example.com');
      const tutorListing = await listingOf(c, tutor);
      return c.query(`INSERT INTO bookings (consumer_id, listing_id, provider_id, preferred_datetime, service_address)
                      VALUES (?, ?, ?, '2026-12-30 10:00:00', 'Test address')`, [consumer, tutorListing, plumber]);
    } },
  { id: 'R18', name: 'Booking by a consumer who does not exist (invalid FK)', expect: BAD_FK,
    run: async c => {
      const plumber = await providerId(c, 'demo.plumber@example.com');
      return c.query(`INSERT INTO bookings (consumer_id, listing_id, provider_id, preferred_datetime, service_address)
                      VALUES (999999, ?, ?, '2026-12-30 10:00:00', 'Test address')`, [await listingOf(c, plumber), plumber]);
    } },
  { id: 'R19', name: "Booking status that does not exist", expect: BAD_ENUM,
    run: async c => { const b = await makeBooking(c);
      return c.query("UPDATE bookings SET status = 'paid' WHERE booking_id = ?", [b.booking]); } },
  { id: 'R20', name: 'Cancelled without saying who cancelled', expect: CHECK_RULE,
    run: async c => { const b = await makeBooking(c);
      return c.query("UPDATE bookings SET status = 'cancelled' WHERE booking_id = ?", [b.booking]); } },
  { id: 'R21', name: 'Provider cancels without a reason', expect: CHECK_RULE,
    run: async c => { const b = await makeBooking(c);
      return c.query("UPDATE bookings SET status = 'cancelled', cancelled_by = 'provider' WHERE booking_id = ?", [b.booking]); } },
  { id: 'R22', name: 'Provider cancels with a reason', expect: OK,
    run: async c => { const b = await makeBooking(c);
      return c.query("UPDATE bookings SET status = 'cancelled', cancelled_by = 'provider', cancel_reason = 'Not available that day' WHERE booking_id = ?", [b.booking]); } },
  { id: 'R23', name: 'Consumer cancels (reason optional)', expect: OK,
    run: async c => { const b = await makeBooking(c);
      return c.query("UPDATE bookings SET status = 'cancelled', cancelled_by = 'consumer' WHERE booking_id = ?", [b.booking]); } },
  { id: 'R24', name: 'cancelled_by set on a booking that is not cancelled', expect: CHECK_RULE,
    run: async c => { const b = await makeBooking(c);
      return c.query("UPDATE bookings SET cancelled_by = 'consumer' WHERE booking_id = ?", [b.booking]); } },

  // --- reviews ---------------------------------------------------------
  { id: 'R25', name: 'Valid review on a completed booking', expect: OK,
    run: async c => { const b = await makeBooking(c, 'completed');
      return c.query('INSERT INTO reviews (booking_id, consumer_id, provider_id, rating, comment) VALUES (?, ?, ?, 5, ?)',
                     [b.booking, b.consumer, b.provider, 'Test review']); } },
  { id: 'R26', name: 'Rating 6 (must be 1 to 5)', expect: CHECK_RULE,
    run: async c => { const b = await makeBooking(c, 'completed');
      return c.query('INSERT INTO reviews (booking_id, consumer_id, provider_id, rating) VALUES (?, ?, ?, 6)',
                     [b.booking, b.consumer, b.provider]); } },
  { id: 'R27', name: 'Second review for the same booking', expect: DUPLICATE,
    run: async c => { const b = await makeBooking(c, 'completed');
      await c.query('INSERT INTO reviews (booking_id, consumer_id, provider_id, rating) VALUES (?, ?, ?, 4)', [b.booking, b.consumer, b.provider]);
      return c.query('INSERT INTO reviews (booking_id, consumer_id, provider_id, rating) VALUES (?, ?, ?, 1)', [b.booking, b.consumer, b.provider]); } },
  { id: 'R28', name: 'Hide a review without reason or admin', expect: CHECK_RULE,
    run: async c => { const b = await makeBooking(c, 'completed');
      const [r] = await c.query('INSERT INTO reviews (booking_id, consumer_id, provider_id, rating) VALUES (?, ?, ?, 2)', [b.booking, b.consumer, b.provider]);
      return c.query('UPDATE reviews SET is_hidden = TRUE WHERE review_id = ?', [r.insertId]); } },
  { id: 'R29', name: 'Hide a review with reason, admin and time (audit trail)', expect: OK,
    run: async c => { const b = await makeBooking(c, 'completed'); const admin = await makeAdmin(c);
      const [r] = await c.query('INSERT INTO reviews (booking_id, consumer_id, provider_id, rating) VALUES (?, ?, ?, 1)', [b.booking, b.consumer, b.provider]);
      await c.query('UPDATE reviews SET is_hidden = TRUE, hidden_reason = ?, hidden_by = ?, hidden_at = NOW() WHERE review_id = ?',
                    ['Abusive language', admin, r.insertId]);
      return c.query(`INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason)
                      VALUES (?, 'hide_review', 'review', ?, 'Abusive language')`, [admin, r.insertId]); } },

  // --- history is protected (RESTRICT, D1) ------------------------------
  { id: 'R30', name: 'Delete a consumer who has bookings', expect: IN_USE,
    run: async c => { const b = await makeBooking(c);
      return c.query('DELETE FROM users WHERE user_id = ?', [b.consumer]); } },
  { id: 'R31', name: 'Delete a provider account that has bookings', expect: IN_USE,
    run: async c => { await makeBooking(c);
      return c.query('DELETE FROM users WHERE email = ?', ['demo.plumber@example.com']); } },
  { id: 'R32', name: 'Delete a listing that has bookings', expect: IN_USE,
    run: async c => { const b = await makeBooking(c);
      return c.query('DELETE FROM service_listings WHERE listing_id = ?', [b.listing]); } },
  { id: 'R33', name: 'Delete a booking that has a review', expect: IN_USE,
    run: async c => { const b = await makeBooking(c, 'completed');
      await c.query('INSERT INTO reviews (booking_id, consumer_id, provider_id, rating) VALUES (?, ?, ?, 5)', [b.booking, b.consumer, b.provider]);
      return c.query('DELETE FROM bookings WHERE booking_id = ?', [b.booking]); } },
  { id: 'R34', name: 'Delete a parent category that has subcategories', expect: IN_USE,
    run: c => c.query("DELETE FROM categories WHERE name = 'Plumbing' AND parent_id IS NULL") },
  { id: 'R35', name: 'Delete a provider with no bookings: profile, categories, areas go too (CASCADE)', expect: OK,
    run: async c => {
      const p = await providerId(c, 'demo.painter@example.com');
      await c.query('DELETE FROM users WHERE email = ?', ['demo.painter@example.com']);
      const [[left]] = await c.query(
        `SELECT (SELECT COUNT(*) FROM provider_profiles WHERE provider_id = ?)
              + (SELECT COUNT(*) FROM provider_categories WHERE provider_id = ?)
              + (SELECT COUNT(*) FROM provider_service_areas WHERE provider_id = ?) AS total`, [p, p, p]);
      if (left.total !== 0) throw new Error(`${left.total} child rows were left behind`);
    } },

  // --- the app user's limited rights (D8) -------------------------------
  { id: 'R36', name: 'App user changes an audit log entry', expect: NO_RIGHTS,
    run: c => c.query("UPDATE admin_audit_log SET reason = 'changed' WHERE log_id = 1") },
  { id: 'R37', name: 'App user deletes audit log entries', expect: NO_RIGHTS,
    run: c => c.query('DELETE FROM admin_audit_log WHERE log_id = 1') },
  { id: 'R38', name: 'App user creates a table', expect: NO_RIGHTS, noTransaction: true,
    run: c => c.query('CREATE TABLE rules_test_table (id INT)') }
];

// ---------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------
async function main() {
  const conn = await pool.getConnection();
  let passed = 0;
  const failures = [];

  try {
    const [[demo]] = await conn.query("SELECT COUNT(*) AS total FROM users WHERE email LIKE 'demo.%@example.com'");
    if (demo.total < 8) throw new Error('Demo data not found. Run npm run seed:demo first.');

    console.log(`Running ${tests.length} business-rule tests as ${process.env.DB_USER}...\n`);

    for (const t of tests) {
      let got = OK;
      let detail = '';
      // DDL (CREATE TABLE) would end a transaction, so that test runs on its own
      if (!t.noTransaction) await conn.beginTransaction();
      try {
        await t.run(conn);
      } catch (err) {
        got = err.code || 'ERROR';
        detail = err.message;
      } finally {
        if (!t.noTransaction) await conn.rollback(); // leave the database unchanged
      }

      const ok = got === t.expect;
      if (ok) passed++; else failures.push({ ...t, got, detail });
      const expectText = t.expect === OK ? 'allowed' : `refused (${t.expect})`;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${t.id.padEnd(4)} ${t.name}  ->  expected ${expectText}`);
    }

    console.log(`\n${passed} of ${tests.length} passed.`);
    for (const f of failures) {
      console.log(`\n${f.id} got ${f.got}${f.detail ? ': ' + f.detail : ''}`);
    }
    if (failures.length) process.exitCode = 1;
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch(err => {
  console.error('Tests could not run:', err.message);
  process.exitCode = 1;
});
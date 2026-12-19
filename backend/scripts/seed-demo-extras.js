// backend/scripts/seed-demo-extras.js
// Adds profile details (hours, skills, shop, languages...) to the FICTIONAL demo
// providers from database/demo-profile-extras.sql. Needs migration 002 first.
// Run with: npm run seed:demo-extras   (safe to run again)

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const FILE = path.join(__dirname, '..', '..', 'database', 'demo-profile-extras.sql');
const EXPECTED = { hours: 18, skills: 16 };   // rows the file adds; update if you change it

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to load demo data: NODE_ENV is production.');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    multipleStatements: true, allowPublicKeyRetrieval: true
  });
  try {
    const [[demo]] = await conn.query("SELECT COUNT(*) AS n FROM users WHERE email LIKE 'demo.%@example.com' AND role = 'provider'");
    if (!demo.n) throw new Error('No demo providers found. Run npm run seed:demo first.');
    await conn.beginTransaction();
    await conn.query(fs.readFileSync(FILE, 'utf8'));
    const [[h]] = await conn.query(
      "SELECT COUNT(*) AS n FROM provider_hours ph JOIN provider_profiles pp ON pp.provider_id = ph.provider_id JOIN users u ON u.user_id = pp.user_id WHERE u.email LIKE 'demo.%@example.com'");
    const [[s]] = await conn.query(
      "SELECT COUNT(*) AS n FROM provider_skills ps JOIN provider_profiles pp ON pp.provider_id = ps.provider_id JOIN users u ON u.user_id = pp.user_id WHERE u.email LIKE 'demo.%@example.com'");
    if (h.n !== EXPECTED.hours || s.n !== EXPECTED.skills) {
      throw new Error(`Expected ${EXPECTED.hours} hour rows and ${EXPECTED.skills} skills, got ${h.n} and ${s.n}. Nothing was saved.`);
    }
    await conn.commit();
    console.log(`Demo profile details saved: ${h.n} opening-hour rows, ${s.n} skills.`);
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    await conn.end();
  }
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; });

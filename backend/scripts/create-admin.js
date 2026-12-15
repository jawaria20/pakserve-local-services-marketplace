// backend/scripts/create-admin.js
// Creates the PakServe administrator account. Admins cannot sign up on
// the website; this script is the only way to create one.
// Run with: npm run admin:create
//
// Reads from backend/.env:
//   ADMIN_NAME, ADMIN_EMAIL, ADMIN_PHONE, ADMIN_CITY, ADMIN_PASSWORD
// After it succeeds, DELETE the ADMIN_PASSWORD line from .env.

const bcrypt = require('bcryptjs');
const pool = require('../src/config/db');
const { isValidCity } = require('../src/config/cities');

const BCRYPT_COST = 12;

async function main() {
  const name = (process.env.ADMIN_NAME || '').trim();
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const phone = (process.env.ADMIN_PHONE || '').trim();
  const city = (process.env.ADMIN_CITY || '').trim();
  const password = process.env.ADMIN_PASSWORD || '';

  // Check every value before touching the database
  const problems = [];
  if (name.length < 3) problems.push('ADMIN_NAME must be at least 3 characters');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('ADMIN_EMAIL must be a valid email');
  if (!/^03[0-9]{9}$/.test(phone)) problems.push('ADMIN_PHONE must look like 03001234567');
  if (!isValidCity(city)) problems.push('ADMIN_CITY must be one of the cities in src/config/cities.js');
  if (password.length < 12 || password.length > 64 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    problems.push('ADMIN_PASSWORD must be 12 to 64 characters with letters and numbers');
  }
  if (problems.length) throw new Error('Fix backend/.env first:\n  - ' + problems.join('\n  - '));

  const [existing] = await pool.query('SELECT role FROM users WHERE email = ?', [email]);
  if (existing.length) throw new Error(`An account with ${email} already exists (role: ${existing[0].role}). Nothing was changed.`);

  const hash = await bcrypt.hash(password, BCRYPT_COST);
  await pool.query(
    `INSERT INTO users (full_name, email, password_hash, phone, role, city, is_verified, is_active)
     VALUES (?, ?, ?, ?, 'admin', ?, TRUE, TRUE)`,
    [name, email, hash, phone, city]
  );

  console.log(`Admin account created for ${email}.`);
  console.log('Now delete the ADMIN_PASSWORD line from backend/.env.');
}

main()
  .catch(err => {
    console.error('Admin NOT created:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

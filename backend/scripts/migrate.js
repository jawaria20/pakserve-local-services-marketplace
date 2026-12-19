// backend/scripts/migrate.js
// Brings an existing PakServe database up to date with the files in database/migrations/.
// Run with: npm run db:migrate
//
// - Each file runs once. Finished files are recorded in the table schema_migrations,
//   so running this again does nothing.
// - Files run in name order: 002_..., 003_..., and so on.
// - schema.sql (the original tables) counts as version 001 and is not run here.
// - MySQL cannot undo table changes halfway, so take a backup first
//   (see database/README.md, "Backup and restore").

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const mysql = require('mysql2/promise');

const DIR = path.join(__dirname, '..', '..', 'database', 'migrations');

// The app's own user (DB_USER) is not allowed to change tables, on purpose.
// Migrations therefore run as a MySQL admin (usually root). The password is
// asked for here and never saved. (MIGRATE_DB_USER / MIGRATE_DB_PASSWORD can
// be set for automatic runs, but do not put the root password in .env.)
function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (text) => { if (text.includes(question)) rl.output.write(text); };   // do not echo the password
    }
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  });
}

async function main() {
  const user = process.env.MIGRATE_DB_USER || (await ask('MySQL admin user [root]: ')).trim() || 'root';
  const password = process.env.MIGRATE_DB_PASSWORD ?? await ask(`Password for ${user}: `, true);

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user,
    password,
    database: process.env.DB_NAME,
    multipleStatements: true,          // a migration file holds several statements
    allowPublicKeyRetrieval: true
  });

  try {
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version    VARCHAR(100) NOT NULL PRIMARY KEY,
      applied_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`);

    const [done] = await conn.query('SELECT version FROM schema_migrations');
    const applied = new Set(done.map(r => r.version));
    const files = fs.readdirSync(DIR).filter(f => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();
    const pending = files.filter(f => !applied.has(f));

    if (!pending.length) {
      console.log('Database is up to date. Nothing to do.');
      return;
    }

    for (const file of pending) {
      process.stdout.write(`Applying ${file} ... `);
      try {
        await conn.query(fs.readFileSync(path.join(DIR, file), 'utf8'));
        await conn.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
        console.log('done');
      } catch (err) {
        console.log('FAILED');
        console.error(`\n${err.code || ''} ${err.sqlMessage || err.message}`);
        console.error('Nothing after this point was applied. Restore your backup, fix the problem, and run again.');
        process.exitCode = 1;
        return;
      }
    }
    console.log(`\n${pending.length} migration(s) applied.`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`Could not run migrations: ${err.code || ''} ${err.message}`);
  console.error('Check that MySQL is running and backend/.env is correct.');
  process.exitCode = 1;
});

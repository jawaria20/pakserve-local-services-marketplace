# PakServe database

MySQL 8.4 LTS database for **PakServe: Local Services Marketplace**: 12 tables, 20 foreign keys, 12 CHECK rules.
Design, data dictionary and decisions D1 to D11 are in the database design document.

## Files

| File | What it is | Run with |
|---|---|---|
| `schema.sql` | Creates `pakserve_db` and its 12 empty tables | Workbench, as root |
| `verify-schema.sql` | Checks T1.1 to T1.6 (tables, keys, rules, app user rights) | Workbench |
| `seed.sql` | Real starting data: 10 categories, 61 subcategories. Safe to run twice | Workbench, as root |
| `verify-seed.sql` | Checks T1.7 to T1.10 | Workbench |
| `demo-data.sql` | **Fictional** demo accounts for testing. Never on the live site | `npm run seed:demo` only |
| `verify-demo.sql` | Checks T1.11 to T1.17 | Workbench |
| `verify-restore.sql` | Compares a restored backup with the real database | Workbench |

Scripts in `backend/scripts/` (run inside the `backend` folder):

| Command | What it does |
|---|---|
| `npm run db:test` | Checks the backend can connect as `pakserve_app` |
| `npm run seed:demo` | Loads the demo data (hashes `DEMO_PASSWORD` in memory, refuses on production) |
| `npm run db:rules` | Runs 38 business-rule tests; every test is rolled back, nothing changes |

## Setting up on a new computer

1. Install MySQL Community Server 8.4 LTS and MySQL Workbench.
2. In Workbench (root), open and run `schema.sql`.
3. Create the app user. Choose your own strong password; never save it in a file or on GitHub:

   ```sql
   CREATE USER 'pakserve_app'@'localhost' IDENTIFIED BY 'CHOOSE_A_STRONG_PASSWORD';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.users                  TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.auth_tokens            TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.categories             TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.provider_profiles      TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.provider_categories    TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.provider_service_areas TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.provider_portfolio     TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.service_listings       TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.bookings               TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.reviews                TO 'pakserve_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE ON pakserve_db.notifications          TO 'pakserve_app'@'localhost';
   -- Audit log: read and add only, never change or delete (D8)
   GRANT SELECT, INSERT ON pakserve_db.admin_audit_log TO 'pakserve_app'@'localhost';
   ```

   Close the tab with **Don't Save**.
4. Run `verify-schema.sql` and check T1.1 to T1.6.
5. Run `seed.sql`, then `verify-seed.sql`.
6. Copy `backend/.env.example` to `backend/.env` and fill in the values
   (a value containing `#` must be in double quotes).
7. In `backend`: `npm install`, then `npm run db:test`.
8. For local testing only: `npm run seed:demo`, then `verify-demo.sql` and `npm run db:rules`.

To change the app user's password later (its rights stay the same):

```sql
ALTER USER 'pakserve_app'@'localhost' IDENTIFIED BY 'NEW_STRONG_PASSWORD';
```

Then update `DB_PASSWORD` in `backend/.env`.

## Backup

Backups contain users' data and password hashes, so they are **never** uploaded to GitHub
(`database/backups/` is in `.gitignore`). Keep a copy on a USB drive or private cloud storage too.

Run in **Command Prompt** (cmd), from the project folder. Use cmd, not PowerShell.

```
set MYSQL_BIN=C:\Program Files\MySQL\MySQL Server 8.4\bin
mkdir database\backups
"%MYSQL_BIN%\mysqldump.exe" -u root -p --single-transaction --routines --triggers --no-tablespaces --result-file=database\backups\pakserve_db_2026-12-15.sql pakserve_db
```

Change the date in the file name each time. `-p` asks for the root password (it is not shown while typing).

| Option | Meaning |
|---|---|
| `--single-transaction` | Takes a consistent snapshot without locking the tables |
| `--routines --triggers` | Includes stored code (none yet, ready for later) |
| `--no-tablespaces` | Skips tablespace details that need extra rights |
| `--result-file` | Writes the file directly (avoids encoding problems) |

## Restore test (safe: uses a separate copy)

A backup is only proven when it has been restored. This restores into a **test copy**,
so the real `pakserve_db` is not touched.

```
"%MYSQL_BIN%\mysql.exe" -u root -p -e "CREATE DATABASE pakserve_restore_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
"%MYSQL_BIN%\mysql.exe" -u root -p pakserve_restore_test < database\backups\pakserve_db_2026-12-15.sql
```

Then run `verify-restore.sql` in Workbench: `original` must equal `restored` on every row.
Finally delete the **test copy** only:

```
"%MYSQL_BIN%\mysql.exe" -u root -p -e "DROP DATABASE pakserve_restore_test"
```

## Restoring the real database (only after data loss)

**Warning:** this replaces everything in `pakserve_db`. Take a fresh backup first if the
current data matters.

```
"%MYSQL_BIN%\mysql.exe" -u root -p pakserve_db < database\backups\pakserve_db_YYYY-MM-DD.sql
```

## Starting again from empty (development only)

**Warning:** `DROP DATABASE` deletes every table and every row permanently. Back up first.

```sql
DROP DATABASE pakserve_db;
```

Then repeat setup steps 2, 4, 5 and 8. The `pakserve_app` user and its rights stay in MySQL,
so step 3 is not needed again.

## Migrations (changes after the first version)

`schema.sql` is the first version of the database (version 001) and is not edited.
Later changes are added as numbered files in `database/migrations/`, which only
ADD tables, columns and rules:

| File | What it adds |
|---|---|
| `002_provider_profile_v2.sql` | Online status (`users.last_seen_at`), provider shop / visit fee / warranty / emergency / languages / skills, shop photos (`photo_type`), booking budget, and 4 new tables: `provider_hours`, `category_skills` (82 skills seeded), `provider_skills`, `profile_reports`. Also gives the app user its permissions on the new tables. |

**To apply them** (once, on an existing database):

1. Take a backup first (MySQL Workbench: Server > Data Export > `pakserve_db` > Export to Self-Contained File).
2. `cd backend` then `npm run db:migrate`
3. Type the MySQL admin user (press Enter for `root`) and its password. The password is not shown or saved.

Running it again is safe: finished files are recorded in the table `schema_migrations` and skipped.

**Demo details** for the fictional demo providers (hours, skills, shop, languages):
`npm run seed:demo-extras` (safe to run again; refuses when `NODE_ENV=production`).

For a brand-new database: run `schema.sql`, `seed.sql`, then `npm run db:migrate`, `npm run seed:demo` and `npm run seed:demo-extras`.

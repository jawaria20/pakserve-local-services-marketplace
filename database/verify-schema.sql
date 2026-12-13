-- =====================================================================
-- PakServe: database/verify-schema.sql
-- Purpose: re-runnable checks that schema.sql built the approved design.
-- How to run: in MySQL Workbench, run ONE query at a time and compare
-- the result with the "Expected" comment above it.
-- First recorded run: 14 Dec 2026 on MySQL 8.4.13 (Module 1, Step 5).
-- =====================================================================

-- T1.1  Database exists with Unicode, case-insensitive text
-- Expected: 1 row -> utf8mb4 | utf8mb4_0900_ai_ci
SELECT DEFAULT_CHARACTER_SET_NAME, DEFAULT_COLLATION_NAME
FROM information_schema.SCHEMATA
WHERE SCHEMA_NAME = 'pakserve_db';

-- T1.2  All 12 approved tables exist
-- Expected: 12 rows (admin_audit_log ... users)
SELECT TABLE_NAME
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'pakserve_db'
ORDER BY TABLE_NAME;

-- T1.3  All 20 foreign keys with the approved delete rules (D1)
-- Expected: 20 rows; RESTRICT on bookings, reviews, categories.parent
SELECT TABLE_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME, DELETE_RULE
FROM information_schema.REFERENTIAL_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = 'pakserve_db'
ORDER BY TABLE_NAME, CONSTRAINT_NAME;

-- T1.4  All 12 CHECK constraints
-- Expected: 12 rows (bookings 2, provider_profiles 5, reviews 2,
--           service_listings 2, users 1)
SELECT TABLE_NAME, CONSTRAINT_NAME
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = 'pakserve_db' AND CONSTRAINT_TYPE = 'CHECK'
ORDER BY TABLE_NAME;

-- T1.5  One primary category per provider (D2)
-- Expected: primary_provider_id ... GENERATED ALWAYS AS ... VIRTUAL
--           and UNIQUE KEY uq_pc_one_primary
SHOW CREATE TABLE pakserve_db.provider_categories;

-- T1.6  App user privileges (D8)
-- Expected: USAGE line, 11 lines with SELECT, INSERT, UPDATE, DELETE,
--           and admin_audit_log with SELECT, INSERT only
SHOW GRANTS FOR 'pakserve_app'@'localhost';

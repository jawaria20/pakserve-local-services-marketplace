-- =====================================================================
-- PakServe: database/verify-restore.sql
-- After restoring a backup into pakserve_restore_test, compares it
-- with the real pakserve_db. Expected: original = restored on every row.
-- =====================================================================

SELECT 'tables' AS checked,
       (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'pakserve_db')           AS original,
       (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'pakserve_restore_test') AS restored
UNION ALL
SELECT 'foreign keys',
       (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = 'pakserve_db'),
       (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = 'pakserve_restore_test')
UNION ALL
SELECT 'check rules',
       (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = 'pakserve_db' AND CONSTRAINT_TYPE = 'CHECK'),
       (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = 'pakserve_restore_test' AND CONSTRAINT_TYPE = 'CHECK')
UNION ALL
SELECT 'categories',             (SELECT COUNT(*) FROM pakserve_db.categories),             (SELECT COUNT(*) FROM pakserve_restore_test.categories)
UNION ALL
SELECT 'users',                  (SELECT COUNT(*) FROM pakserve_db.users),                  (SELECT COUNT(*) FROM pakserve_restore_test.users)
UNION ALL
SELECT 'provider_profiles',      (SELECT COUNT(*) FROM pakserve_db.provider_profiles),      (SELECT COUNT(*) FROM pakserve_restore_test.provider_profiles)
UNION ALL
SELECT 'provider_categories',    (SELECT COUNT(*) FROM pakserve_db.provider_categories),    (SELECT COUNT(*) FROM pakserve_restore_test.provider_categories)
UNION ALL
SELECT 'provider_service_areas', (SELECT COUNT(*) FROM pakserve_db.provider_service_areas), (SELECT COUNT(*) FROM pakserve_restore_test.provider_service_areas)
UNION ALL
SELECT 'service_listings',       (SELECT COUNT(*) FROM pakserve_db.service_listings),       (SELECT COUNT(*) FROM pakserve_restore_test.service_listings)
UNION ALL
SELECT 'bookings',               (SELECT COUNT(*) FROM pakserve_db.bookings),               (SELECT COUNT(*) FROM pakserve_restore_test.bookings)
UNION ALL
SELECT 'reviews',                (SELECT COUNT(*) FROM pakserve_db.reviews),                (SELECT COUNT(*) FROM pakserve_restore_test.reviews);
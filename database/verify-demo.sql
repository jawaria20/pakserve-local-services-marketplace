-- =====================================================================
-- PakServe: database/verify-demo.sql
-- Checks the demo data loaded by npm run seed:demo.
-- Run each query and compare with "Expected".
-- =====================================================================

USE pakserve_db;

-- T1.11 Demo users by role              Expected: consumer 2, provider 6
SELECT role, COUNT(*) AS total
FROM users
WHERE email LIKE '%@example.com'
GROUP BY role;

-- T1.12 Every password is a bcrypt hash  Expected: 8 rows, all starting
--       $2b$12$ and 60 characters long (no plain passwords)
SELECT email, LEFT(password_hash, 7) AS hash_start, CHAR_LENGTH(password_hash) AS hash_length
FROM users
WHERE email LIKE '%@example.com'
ORDER BY user_id;

-- T1.13 Providers, status and account   Expected 6 rows:
--       Bilal approved/active, Imran approved/active, Sana approved/active,
--       Kashif pending, Faisal rejected (with reason), Tariq approved/INACTIVE
SELECT u.full_name, pp.status, u.is_active, pp.rejection_reason
FROM provider_profiles pp
JOIN users u ON u.user_id = pp.user_id
ORDER BY pp.provider_id;

-- T1.14 One primary category each        Expected: 6 rows, primaries = 1
SELECT u.full_name,
       COUNT(*)            AS categories,
       SUM(pc.is_primary)  AS primaries
FROM provider_categories pc
JOIN provider_profiles pp ON pp.provider_id = pc.provider_id
JOIN users u              ON u.user_id = pp.user_id
GROUP BY pc.provider_id, u.full_name
ORDER BY pc.provider_id;

-- T1.15 Search preview: who may appear for a city
--       Only approved providers with an active account, matched by
--       SERVICE AREA, each provider once (DISTINCT).
--       Expected for Bahawalpur: 2 (Bilal, Imran)
--       Kashif (pending) and Tariq (suspended) must NOT appear.
SELECT DISTINCT u.full_name, psa.city
FROM provider_profiles pp
JOIN users u                    ON u.user_id = pp.user_id
JOIN provider_service_areas psa ON psa.provider_id = pp.provider_id
JOIN service_listings sl        ON sl.provider_id = pp.provider_id AND sl.is_active = TRUE
WHERE pp.status = 'approved'
  AND u.is_active = TRUE
  AND psa.city = 'Bahawalpur'
ORDER BY u.full_name;

-- T1.16 Search preview: Multan            Expected: 1 (Imran only;
--       Faisal is rejected). Imran has 2 listings but appears once.
SELECT DISTINCT u.full_name, psa.city
FROM provider_profiles pp
JOIN users u                    ON u.user_id = pp.user_id
JOIN provider_service_areas psa ON psa.provider_id = pp.provider_id
JOIN service_listings sl        ON sl.provider_id = pp.provider_id AND sl.is_active = TRUE
WHERE pp.status = 'approved'
  AND u.is_active = TRUE
  AND psa.city = 'Multan';

-- T1.17 Nothing fake                      Expected: 0 bookings, 0 reviews
SELECT (SELECT COUNT(*) FROM bookings) AS bookings,
       (SELECT COUNT(*) FROM reviews)  AS reviews;
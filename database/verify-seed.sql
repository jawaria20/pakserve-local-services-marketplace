-- =====================================================================
-- PakServe: database/verify-seed.sql
-- Checks that seed.sql loaded the approved category list.
-- Run each query and compare with "Expected".
-- =====================================================================

-- T1.7  Parent categories          Expected: 10
SELECT COUNT(*) AS parents
FROM pakserve_db.categories
WHERE parent_id IS NULL;

-- T1.8  Subcategories              Expected: 61
SELECT COUNT(*) AS subcategories
FROM pakserve_db.categories
WHERE parent_id IS NOT NULL;

-- T1.9  Subcategories per parent   Expected: 10 rows:
--       AC 6, Beauty 6, Cleaning 6, Education 7, Electrical 6,
--       Event 6, Home Repair 7, IT 6, Moving 5, Plumbing 6
SELECT p.name AS parent, COUNT(c.category_id) AS subcategories
FROM pakserve_db.categories p
LEFT JOIN pakserve_db.categories c ON c.parent_id = p.category_id
WHERE p.parent_id IS NULL
GROUP BY p.category_id, p.name
ORDER BY p.name;

-- T1.10 All categories active      Expected: 71 active, 0 inactive
SELECT is_active, COUNT(*) AS total
FROM pakserve_db.categories
GROUP BY is_active;
-- =====================================================================
-- PakServe: Local Services Marketplace
-- File:    database/demo-data.sql
-- Purpose: FICTIONAL demo accounts for local testing and the FYP demo.
--          NEVER load this on the live site.
--
-- Do not run this file in Workbench. It is loaded by
--     npm run seed:demo        (backend/scripts/seed-demo.js)
-- The script hashes DEMO_PASSWORD from backend/.env and puts the hash
-- in the variable @demo_hash. Without the script, @demo_hash is NULL
-- and the first INSERT fails, so nothing is saved.
--
-- Contains no password and no hash. All people are fictional:
-- names end in "(Demo)", emails use example.com (a domain reserved
-- for examples), phones are 0300000000x, CNICs start 00000-.
-- No bookings, reviews or ratings: those come only from real use.
-- Needs seed.sql first (categories are looked up by name).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Users: 2 consumers + 6 providers
--    All emails verified so they can log in. Tariq is suspended
--    (is_active = FALSE) to test that search hides him.
-- ---------------------------------------------------------------------
INSERT INTO users (full_name, email, password_hash, phone, role, city, is_verified, is_active)
VALUES
  ('Ayesha Khan (Demo)',    'demo.consumer1@example.com',   @demo_hash, '03000000001', 'consumer', 'Bahawalpur', TRUE, TRUE),
  ('Usman Ali (Demo)',      'demo.consumer2@example.com',   @demo_hash, '03000000002', 'consumer', 'Multan',     TRUE, TRUE),
  ('Bilal Ahmed (Demo)',    'demo.electrician@example.com', @demo_hash, '03000000003', 'provider', 'Bahawalpur', TRUE, TRUE),
  ('Imran Hussain (Demo)',  'demo.plumber@example.com',     @demo_hash, '03000000004', 'provider', 'Bahawalpur', TRUE, TRUE),
  ('Sana Iqbal (Demo)',     'demo.tutor@example.com',       @demo_hash, '03000000005', 'provider', 'Lahore',     TRUE, TRUE),
  ('Kashif Mehmood (Demo)', 'demo.acrepair@example.com',    @demo_hash, '03000000006', 'provider', 'Bahawalpur', TRUE, TRUE),
  ('Faisal Raza (Demo)',    'demo.painter@example.com',     @demo_hash, '03000000007', 'provider', 'Multan',     TRUE, TRUE),
  ('Tariq Javed (Demo)',    'demo.carpenter@example.com',   @demo_hash, '03000000008', 'provider', 'Bahawalpur', TRUE, FALSE);

-- ---------------------------------------------------------------------
-- 2. Provider profiles, one per provider user (found by email)
--    approved_by stays NULL: no admin exists yet. Real approvals made
--    in the app will record the admin who decided.
-- ---------------------------------------------------------------------
INSERT INTO provider_profiles
  (user_id, cnic, experience_years, description, availability, status, rejection_reason, reviewed_at)
SELECT u.user_id, v.cnic, v.experience_years, v.description, v.availability,
       v.status, v.rejection_reason,
       CASE WHEN v.status = 'pending' THEN NULL ELSE NOW() END
FROM (
  VALUES
    ROW('demo.electrician@example.com', '00000-0000001-0', 8,
        'Demo profile. House wiring, fault finding, fan and light fitting, UPS installation.',
        'Mon to Sat, 9 am to 7 pm', 'approved', NULL),
    ROW('demo.plumber@example.com',     '00000-0000002-0', 6,
        'Demo profile. Leak repair, pipe fitting and geyser installation in Bahawalpur and Multan.',
        'Mon to Sun, 8 am to 8 pm', 'approved', NULL),
    ROW('demo.tutor@example.com',       '00000-0000003-0', 4,
        'Demo profile. Home tuition in Maths and Physics for Matric and FSc students.',
        'Mon to Fri, 4 pm to 8 pm', 'approved', NULL),
    ROW('demo.acrepair@example.com',    '00000-0000004-0', 5,
        'Demo profile. Split AC installation and general service.',
        'Mon to Sat, 10 am to 6 pm', 'pending', NULL),
    ROW('demo.painter@example.com',     '00000-0000005-0', 2,
        'Demo profile. Interior and exterior wall painting.',
        'Mon to Sat, 9 am to 5 pm', 'rejected',
        'Work experience details are incomplete. Please add your recent work and apply again.'),
    ROW('demo.carpenter@example.com',   '00000-0000006-0', 10,
        'Demo profile. Furniture repair and custom woodwork.',
        'Mon to Sat, 9 am to 6 pm', 'approved', NULL)
) AS v (email, cnic, experience_years, description, availability, status, rejection_reason)
JOIN users u ON u.email = v.email;

-- ---------------------------------------------------------------------
-- 3. Provider categories (subcategories, found by name)
--    Exactly one is_primary = TRUE per provider (D2).
-- ---------------------------------------------------------------------
INSERT INTO provider_categories (provider_id, category_id, is_primary)
SELECT pp.provider_id, c.category_id, v.is_primary
FROM (
  VALUES
    ROW('demo.electrician@example.com', 'Electrician (Wiring & Fittings)', TRUE),
    ROW('demo.electrician@example.com', 'Fan & Light Installation',        FALSE),
    ROW('demo.electrician@example.com', 'UPS & Inverter Installation',     FALSE),
    ROW('demo.plumber@example.com',     'Plumber',                         TRUE),
    ROW('demo.plumber@example.com',     'Geyser Installation & Repair',    FALSE),
    ROW('demo.tutor@example.com',       'Matric / O-Level Tutor',          TRUE),
    ROW('demo.tutor@example.com',       'FSc / A-Level Tutor',             FALSE),
    ROW('demo.acrepair@example.com',    'AC Installation & Service',       TRUE),
    ROW('demo.painter@example.com',     'Painter',                         TRUE),
    ROW('demo.carpenter@example.com',   'Carpenter',                       TRUE)
) AS v (email, category_name, is_primary)
JOIN users u              ON u.email = v.email
JOIN provider_profiles pp ON pp.user_id = u.user_id
JOIN categories c         ON c.parent_id IS NOT NULL AND c.name = v.category_name;

-- ---------------------------------------------------------------------
-- 4. Service areas: the cities each provider works in.
--    The plumber serves 2 cities, to test location search.
-- ---------------------------------------------------------------------
INSERT INTO provider_service_areas (provider_id, city)
SELECT pp.provider_id, v.city
FROM (
  VALUES
    ROW('demo.electrician@example.com', 'Bahawalpur'),
    ROW('demo.plumber@example.com',     'Bahawalpur'),
    ROW('demo.plumber@example.com',     'Multan'),
    ROW('demo.tutor@example.com',       'Lahore'),
    ROW('demo.acrepair@example.com',    'Bahawalpur'),
    ROW('demo.painter@example.com',     'Multan'),
    ROW('demo.carpenter@example.com',   'Bahawalpur')
) AS v (email, city)
JOIN users u              ON u.email = v.email
JOIN provider_profiles pp ON pp.user_id = u.user_id;

-- ---------------------------------------------------------------------
-- 5. Service listings (prices in PKR, demo estimates)
--    The plumber has 2 listings, to test that search shows him once.
--    The rejected painter has none.
-- ---------------------------------------------------------------------
INSERT INTO service_listings
  (provider_id, category_id, title, description, price_min, price_max, duration_estimate)
SELECT pp.provider_id, c.category_id, v.title, v.description, v.price_min, v.price_max, v.duration
FROM (
  VALUES
    ROW('demo.electrician@example.com', 'Electrician (Wiring & Fittings)',
        'House wiring and fault repair', 'Demo listing. Finding and fixing wiring faults, new points and switchboards.',
        1500, 8000, '1 to 4 hours'),
    ROW('demo.electrician@example.com', 'Fan & Light Installation',
        'Ceiling fan installation', 'Demo listing. Fitting a new ceiling fan, including hook check.',
        800, 1500, '1 hour'),
    ROW('demo.plumber@example.com', 'Plumber',
        'Leak repair and pipe fitting', 'Demo listing. Tap, pipe and joint leaks; new pipe fitting.',
        1000, 5000, '1 to 3 hours'),
    ROW('demo.plumber@example.com', 'Geyser Installation & Repair',
        'Gas geyser installation', 'Demo listing. Installing a gas geyser with connections and testing.',
        3000, 6000, '2 to 3 hours'),
    ROW('demo.tutor@example.com', 'Matric / O-Level Tutor',
        'Matric Maths and Physics home tuition', 'Demo listing. Monthly fee, 5 days a week, 1 hour a day.',
        8000, 15000, 'Monthly'),
    ROW('demo.tutor@example.com', 'FSc / A-Level Tutor',
        'FSc Physics home tuition', 'Demo listing. Monthly fee, 5 days a week, 1 hour a day.',
        12000, 20000, 'Monthly'),
    ROW('demo.acrepair@example.com', 'AC Installation & Service',
        'Split AC general service', 'Demo listing. Cleaning, gas pressure check and drain check.',
        2500, 4000, '1 to 2 hours'),
    ROW('demo.carpenter@example.com', 'Carpenter',
        'Furniture repair', 'Demo listing. Repairing chairs, tables, cupboards and doors.',
        1500, 6000, '2 to 5 hours')
) AS v (email, category_name, title, description, price_min, price_max, duration)
JOIN users u              ON u.email = v.email
JOIN provider_profiles pp ON pp.user_id = u.user_id
JOIN categories c         ON c.parent_id IS NOT NULL AND c.name = v.category_name;

-- End of demo-data.sql
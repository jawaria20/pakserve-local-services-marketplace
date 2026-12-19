-- =====================================================================
-- PakServe demo data, part 2: profile details for the FICTIONAL demo providers
-- (hours, skills, shop, languages, visit fee, warranty). Needs migration 002.
-- Run with:  cd backend  &&  npm run seed:demo-extras
-- Safe to run again: it replaces only these demo providers' details.
-- No real people, shops or phone numbers.
-- =====================================================================

-- Bilal (electrician, Bahawalpur): has a shop, home visits and shop work
UPDATE provider_profiles pp JOIN users u ON u.user_id = pp.user_id
SET pp.has_shop = TRUE, pp.shop_name = 'Bilal Electric Works (Demo)', pp.shop_area = 'Satellite Town, Bahawalpur',
    pp.service_mode = 'both', pp.visit_fee = 300, pp.warranty_days = 30, pp.emergency_service = TRUE,
    pp.languages = 'Urdu,Punjabi,Saraiki', pp.price_negotiable = TRUE, pp.show_online = TRUE
WHERE u.email = 'demo.electrician@example.com';

-- Imran (plumber, Bahawalpur and Multan): home visits only
UPDATE provider_profiles pp JOIN users u ON u.user_id = pp.user_id
SET pp.has_shop = FALSE, pp.shop_name = NULL, pp.shop_area = NULL, pp.service_mode = 'home',
    pp.visit_fee = 500, pp.warranty_days = 15, pp.emergency_service = TRUE,
    pp.languages = 'Urdu,Punjabi', pp.price_negotiable = TRUE, pp.show_online = TRUE
WHERE u.email = 'demo.plumber@example.com';

-- Sana (tutor, Lahore): home tuition, no visit fee, no warranty
UPDATE provider_profiles pp JOIN users u ON u.user_id = pp.user_id
SET pp.has_shop = FALSE, pp.shop_name = NULL, pp.shop_area = NULL, pp.service_mode = 'home',
    pp.visit_fee = NULL, pp.warranty_days = NULL, pp.emergency_service = FALSE,
    pp.languages = 'Urdu,English', pp.price_negotiable = TRUE, pp.show_online = TRUE
WHERE u.email = 'demo.tutor@example.com';

-- Weekly hours (1 = Monday ... 7 = Sunday)
DELETE ph FROM provider_hours ph JOIN provider_profiles pp ON pp.provider_id = ph.provider_id JOIN users u ON u.user_id = pp.user_id
WHERE u.email IN ('demo.electrician@example.com', 'demo.plumber@example.com', 'demo.tutor@example.com');

INSERT INTO provider_hours (provider_id, day_of_week, open_time, close_time)
SELECT pp.provider_id, d.day, d.open_time, d.close_time
FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id
JOIN (
  SELECT 'demo.electrician@example.com' AS email, 1 AS day, '09:00' AS open_time, '20:00' AS close_time UNION ALL
  SELECT 'demo.electrician@example.com', 2, '09:00', '20:00' UNION ALL
  SELECT 'demo.electrician@example.com', 3, '09:00', '20:00' UNION ALL
  SELECT 'demo.electrician@example.com', 4, '09:00', '20:00' UNION ALL
  SELECT 'demo.electrician@example.com', 6, '09:00', '20:00' UNION ALL
  SELECT 'demo.electrician@example.com', 7, '11:00', '17:00' UNION ALL
  SELECT 'demo.plumber@example.com', 1, '08:00', '20:00' UNION ALL
  SELECT 'demo.plumber@example.com', 2, '08:00', '20:00' UNION ALL
  SELECT 'demo.plumber@example.com', 3, '08:00', '20:00' UNION ALL
  SELECT 'demo.plumber@example.com', 4, '08:00', '20:00' UNION ALL
  SELECT 'demo.plumber@example.com', 5, '08:00', '20:00' UNION ALL
  SELECT 'demo.plumber@example.com', 6, '08:00', '20:00' UNION ALL
  SELECT 'demo.plumber@example.com', 7, '08:00', '20:00' UNION ALL
  SELECT 'demo.tutor@example.com', 1, '15:00', '20:00' UNION ALL
  SELECT 'demo.tutor@example.com', 2, '15:00', '20:00' UNION ALL
  SELECT 'demo.tutor@example.com', 3, '15:00', '20:00' UNION ALL
  SELECT 'demo.tutor@example.com', 4, '15:00', '20:00' UNION ALL
  SELECT 'demo.tutor@example.com', 6, '10:00', '14:00'
) d ON d.email = u.email;

-- Skills (from each provider's own main category)
DELETE ps FROM provider_skills ps JOIN provider_profiles pp ON pp.provider_id = ps.provider_id JOIN users u ON u.user_id = pp.user_id
WHERE u.email IN ('demo.electrician@example.com', 'demo.plumber@example.com', 'demo.tutor@example.com');

INSERT INTO provider_skills (provider_id, skill_id)
SELECT pp.provider_id, cs.skill_id
FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id
JOIN (
  SELECT 'demo.electrician@example.com' AS email, 'Electrical Services' AS cat, 'House wiring' AS skill UNION ALL
  SELECT 'demo.electrician@example.com', 'Electrical Services', 'DB box & breaker fitting' UNION ALL
  SELECT 'demo.electrician@example.com', 'Electrical Services', 'Fault finding & short circuit repair' UNION ALL
  SELECT 'demo.electrician@example.com', 'Electrical Services', 'Switch & socket replacement' UNION ALL
  SELECT 'demo.electrician@example.com', 'Electrical Services', 'Fan & light installation' UNION ALL
  SELECT 'demo.electrician@example.com', 'Electrical Services', 'UPS & inverter installation' UNION ALL
  SELECT 'demo.electrician@example.com', 'Electrical Services', 'Earthing' UNION ALL
  SELECT 'demo.plumber@example.com', 'Plumbing', 'Leak repair' UNION ALL
  SELECT 'demo.plumber@example.com', 'Plumbing', 'Pipe fitting (PPR & GI)' UNION ALL
  SELECT 'demo.plumber@example.com', 'Plumbing', 'Tap, mixer & shower fitting' UNION ALL
  SELECT 'demo.plumber@example.com', 'Plumbing', 'Gas & electric geyser installation' UNION ALL
  SELECT 'demo.plumber@example.com', 'Plumbing', 'Water motor & pump repair' UNION ALL
  SELECT 'demo.tutor@example.com', 'Education & Tutoring', 'Mathematics' UNION ALL
  SELECT 'demo.tutor@example.com', 'Education & Tutoring', 'Physics' UNION ALL
  SELECT 'demo.tutor@example.com', 'Education & Tutoring', 'Chemistry' UNION ALL
  SELECT 'demo.tutor@example.com', 'Education & Tutoring', 'English'
) s ON s.email = u.email
JOIN categories c ON c.name = s.cat AND c.parent_id IS NULL
JOIN category_skills cs ON cs.category_id = c.category_id AND cs.name = s.skill;

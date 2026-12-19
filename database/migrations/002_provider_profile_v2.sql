-- =====================================================================
-- PakServe migration 002: professional provider profile (19 Dec 2026)
-- Run with:  cd backend  &&  npm run db:migrate
--
-- This file only ADDS to the database. No table, column or relationship
-- from schema.sql is removed or changed, so existing data keeps working.
--
--   users               + last_seen_at          (for "Online")
--   provider_profiles   + show_online, service_mode, has_shop, shop_name, shop_area,
--                         visit_fee, warranty_days, emergency_service, languages,
--                         other_skills, price_negotiable
--   provider_portfolio  + photo_type ('work' or 'shop', max 3 shop photos in code)
--   bookings            + budget (customer's optional budget, price is negotiable)
--   NEW provider_hours   weekly timetable  -> "Open now"
--   NEW category_skills  ready-made skills per main category (seeded below)
--   NEW provider_skills  which skills a provider ticked
--   NEW profile_reports  "Report this profile", handled by the admin
-- =====================================================================

-- 1. Online: when the user last used the app (updated by the server, at most once a minute)
ALTER TABLE users
  ADD COLUMN last_seen_at DATETIME NULL AFTER is_active;

-- 2. Provider profile details
ALTER TABLE provider_profiles
  ADD COLUMN show_online       BOOLEAN       NOT NULL DEFAULT TRUE  AFTER availability,
  ADD COLUMN service_mode      ENUM('home','shop','both') NOT NULL DEFAULT 'home' AFTER show_online,
  ADD COLUMN has_shop          BOOLEAN       NOT NULL DEFAULT FALSE AFTER service_mode,
  ADD COLUMN shop_name         VARCHAR(100)  NULL AFTER has_shop,
  ADD COLUMN shop_area         VARCHAR(150)  NULL AFTER shop_name,         -- area only, never a full address
  ADD COLUMN visit_fee         DECIMAL(10,2) NULL AFTER shop_area,         -- NULL = not stated, 0 = free visit
  ADD COLUMN warranty_days     SMALLINT      NULL AFTER visit_fee,         -- NULL or 0 = no warranty
  ADD COLUMN emergency_service BOOLEAN       NOT NULL DEFAULT FALSE AFTER warranty_days,
  ADD COLUMN languages         SET('Urdu','English','Punjabi','Saraiki','Sindhi','Pashto','Balochi') NULL AFTER emergency_service,
  ADD COLUMN other_skills      VARCHAR(255)  NULL AFTER languages,
  ADD COLUMN price_negotiable  BOOLEAN       NOT NULL DEFAULT TRUE  AFTER other_skills,
  ADD CONSTRAINT chk_pp_visit_fee CHECK (visit_fee IS NULL OR visit_fee BETWEEN 0 AND 100000),
  ADD CONSTRAINT chk_pp_warranty  CHECK (warranty_days IS NULL OR warranty_days BETWEEN 0 AND 365),
  ADD CONSTRAINT chk_pp_shop      CHECK (has_shop = TRUE OR (shop_name IS NULL AND shop_area IS NULL)),
  ADD CONSTRAINT chk_pp_mode_shop CHECK (service_mode = 'home' OR has_shop = TRUE);

-- 3. Photos can be of the shop or of finished work
ALTER TABLE provider_portfolio
  ADD COLUMN photo_type ENUM('work','shop') NOT NULL DEFAULT 'work' AFTER caption;

-- 4. Bookings: the customer may say their budget (the price is agreed with the provider)
ALTER TABLE bookings
  ADD COLUMN budget DECIMAL(10,2) NULL AFTER job_description,
  ADD CONSTRAINT chk_bookings_budget CHECK (budget IS NULL OR budget BETWEEN 0 AND 10000000);

-- 5. Weekly timetable. 1 = Monday ... 7 = Sunday. A missing day means closed.
CREATE TABLE provider_hours (
  provider_id  INT      NOT NULL,
  day_of_week  TINYINT  NOT NULL,
  open_time    TIME     NOT NULL,
  close_time   TIME     NOT NULL,
  CONSTRAINT pk_provider_hours PRIMARY KEY (provider_id, day_of_week),
  CONSTRAINT chk_ph_day   CHECK (day_of_week BETWEEN 1 AND 7),
  CONSTRAINT chk_ph_times CHECK (open_time < close_time),
  CONSTRAINT fk_ph_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 6. Ready-made skills for each MAIN category (providers tick what they can do)
CREATE TABLE category_skills (
  skill_id     INT           NOT NULL AUTO_INCREMENT,
  category_id  INT           NOT NULL,          -- a main category (parent_id IS NULL)
  name         VARCHAR(80)   NOT NULL,
  sort_order   SMALLINT      NOT NULL DEFAULT 0,
  CONSTRAINT pk_category_skills PRIMARY KEY (skill_id),
  CONSTRAINT uq_category_skills UNIQUE (category_id, name),
  CONSTRAINT fk_cs_category FOREIGN KEY (category_id)
    REFERENCES categories (category_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE provider_skills (
  provider_id  INT  NOT NULL,
  skill_id     INT  NOT NULL,
  CONSTRAINT pk_provider_skills PRIMARY KEY (provider_id, skill_id),
  CONSTRAINT fk_ps_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE CASCADE,
  CONSTRAINT fk_ps_skill FOREIGN KEY (skill_id)
    REFERENCES category_skills (skill_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 7. "Report this profile". One open report per person per provider.
CREATE TABLE profile_reports (
  report_id    INT           NOT NULL AUTO_INCREMENT,
  provider_id  INT           NOT NULL,
  reporter_id  INT           NOT NULL,
  reason       ENUM('fake_profile','wrong_information','rude_or_unsafe','spam','other') NOT NULL,
  details      VARCHAR(500)  NULL,
  status       ENUM('open','resolved') NOT NULL DEFAULT 'open',
  admin_note   VARCHAR(255)  NULL,
  resolved_by  INT           NULL,
  resolved_at  DATETIME      NULL,
  created_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  open_key     INT           GENERATED ALWAYS AS (IF(status = 'open', 1, NULL)) STORED,
  CONSTRAINT pk_profile_reports PRIMARY KEY (report_id),
  CONSTRAINT uq_reports_one_open UNIQUE (provider_id, reporter_id, open_key),
  INDEX idx_reports_status (status, created_at),
  CONSTRAINT chk_reports_resolved CHECK (status = 'open' OR resolved_at IS NOT NULL),
  CONSTRAINT fk_reports_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id)
    REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_resolved_by FOREIGN KEY (resolved_by)
    REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- 8. Seed the skills (by main-category NAME, so ids do not matter)
INSERT INTO category_skills (category_id, name, sort_order)
SELECT c.category_id, s.name, s.sort_order
FROM categories c
JOIN (
  SELECT 'Home Repair & Maintenance' AS cat, 'Furniture repair & polish' AS name, 1 AS sort_order UNION ALL
  SELECT 'Home Repair & Maintenance', 'Door & window fitting', 2 UNION ALL
  SELECT 'Home Repair & Maintenance', 'Kitchen cabinets', 3 UNION ALL
  SELECT 'Home Repair & Maintenance', 'Wall paint & distemper', 4 UNION ALL
  SELECT 'Home Repair & Maintenance', 'Tile & marble work', 5 UNION ALL
  SELECT 'Home Repair & Maintenance', 'Roof & wall seepage repair', 6 UNION ALL
  SELECT 'Home Repair & Maintenance', 'Aluminium & glass windows', 7 UNION ALL
  SELECT 'Home Repair & Maintenance', 'Steel gates & grills', 8 UNION ALL
  SELECT 'Electrical Services', 'House wiring', 1 UNION ALL
  SELECT 'Electrical Services', 'DB box & breaker fitting', 2 UNION ALL
  SELECT 'Electrical Services', 'Fault finding & short circuit repair', 3 UNION ALL
  SELECT 'Electrical Services', 'Switch & socket replacement', 4 UNION ALL
  SELECT 'Electrical Services', 'Fan & light installation', 5 UNION ALL
  SELECT 'Electrical Services', 'UPS & inverter installation', 6 UNION ALL
  SELECT 'Electrical Services', 'Solar panel installation', 7 UNION ALL
  SELECT 'Electrical Services', 'Earthing', 8 UNION ALL
  SELECT 'Electrical Services', 'CCTV camera installation', 9 UNION ALL
  SELECT 'Electrical Services', 'Generator repair', 10 UNION ALL
  SELECT 'Plumbing', 'Leak repair', 1 UNION ALL
  SELECT 'Plumbing', 'Pipe fitting (PPR & GI)', 2 UNION ALL
  SELECT 'Plumbing', 'Tap, mixer & shower fitting', 3 UNION ALL
  SELECT 'Plumbing', 'Commode & wash basin fitting', 4 UNION ALL
  SELECT 'Plumbing', 'Gas & electric geyser installation', 5 UNION ALL
  SELECT 'Plumbing', 'Water motor & pump repair', 6 UNION ALL
  SELECT 'Plumbing', 'Drain & gutter unblocking', 7 UNION ALL
  SELECT 'Plumbing', 'Water tank cleaning', 8 UNION ALL
  SELECT 'AC & Appliance Repair', 'AC installation & shifting', 1 UNION ALL
  SELECT 'AC & Appliance Repair', 'AC service & cleaning', 2 UNION ALL
  SELECT 'AC & Appliance Repair', 'AC gas refilling', 3 UNION ALL
  SELECT 'AC & Appliance Repair', 'Inverter AC repair', 4 UNION ALL
  SELECT 'AC & Appliance Repair', 'Refrigerator repair', 5 UNION ALL
  SELECT 'AC & Appliance Repair', 'Washing machine repair', 6 UNION ALL
  SELECT 'AC & Appliance Repair', 'Microwave & oven repair', 7 UNION ALL
  SELECT 'AC & Appliance Repair', 'LED TV repair', 8 UNION ALL
  SELECT 'Cleaning Services', 'Full house deep cleaning', 1 UNION ALL
  SELECT 'Cleaning Services', 'Kitchen degreasing', 2 UNION ALL
  SELECT 'Cleaning Services', 'Bathroom cleaning', 3 UNION ALL
  SELECT 'Cleaning Services', 'Sofa & carpet shampoo', 4 UNION ALL
  SELECT 'Cleaning Services', 'Water tank cleaning', 5 UNION ALL
  SELECT 'Cleaning Services', 'Termite & pest control', 6 UNION ALL
  SELECT 'Cleaning Services', 'Office cleaning', 7 UNION ALL
  SELECT 'Cleaning Services', 'After-construction cleaning', 8 UNION ALL
  SELECT 'Beauty & Personal Care', 'Bridal makeup', 1 UNION ALL
  SELECT 'Beauty & Personal Care', 'Party makeup', 2 UNION ALL
  SELECT 'Beauty & Personal Care', 'Mehndi design', 3 UNION ALL
  SELECT 'Beauty & Personal Care', 'Facial & skin care', 4 UNION ALL
  SELECT 'Beauty & Personal Care', 'Hair cut & styling', 5 UNION ALL
  SELECT 'Beauty & Personal Care', 'Waxing & threading', 6 UNION ALL
  SELECT 'Beauty & Personal Care', 'Manicure & pedicure', 7 UNION ALL
  SELECT 'Beauty & Personal Care', 'Men''s hair cut & shave', 8 UNION ALL
  SELECT 'Education & Tutoring', 'Mathematics', 1 UNION ALL
  SELECT 'Education & Tutoring', 'Physics', 2 UNION ALL
  SELECT 'Education & Tutoring', 'Chemistry', 3 UNION ALL
  SELECT 'Education & Tutoring', 'Biology', 4 UNION ALL
  SELECT 'Education & Tutoring', 'English', 5 UNION ALL
  SELECT 'Education & Tutoring', 'Urdu', 6 UNION ALL
  SELECT 'Education & Tutoring', 'Computer science', 7 UNION ALL
  SELECT 'Education & Tutoring', 'Quran with Tajweed', 8 UNION ALL
  SELECT 'Education & Tutoring', 'Online classes', 9 UNION ALL
  SELECT 'IT & Computer Services', 'Windows & software installation', 1 UNION ALL
  SELECT 'IT & Computer Services', 'Laptop screen & keyboard repair', 2 UNION ALL
  SELECT 'IT & Computer Services', 'Virus removal & data backup', 3 UNION ALL
  SELECT 'IT & Computer Services', 'Wi-Fi router setup', 4 UNION ALL
  SELECT 'IT & Computer Services', 'Mobile screen & battery replacement', 5 UNION ALL
  SELECT 'IT & Computer Services', 'Printer repair', 6 UNION ALL
  SELECT 'IT & Computer Services', 'Website design', 7 UNION ALL
  SELECT 'IT & Computer Services', 'Logo & graphic design', 8 UNION ALL
  SELECT 'Moving & Transportation', 'House shifting', 1 UNION ALL
  SELECT 'Moving & Transportation', 'Office shifting', 2 UNION ALL
  SELECT 'Moving & Transportation', 'Packing & unpacking', 3 UNION ALL
  SELECT 'Moving & Transportation', 'Furniture dismantling & fitting', 4 UNION ALL
  SELECT 'Moving & Transportation', 'Loader pickup', 5 UNION ALL
  SELECT 'Moving & Transportation', 'Intercity moving', 6 UNION ALL
  SELECT 'Moving & Transportation', 'Driver for your car', 7 UNION ALL
  SELECT 'Event & Photography Services', 'Wedding photography', 1 UNION ALL
  SELECT 'Event & Photography Services', 'Videography & highlights', 2 UNION ALL
  SELECT 'Event & Photography Services', 'Drone shoot', 3 UNION ALL
  SELECT 'Event & Photography Services', 'Event decoration', 4 UNION ALL
  SELECT 'Event & Photography Services', 'Tent & lighting', 5 UNION ALL
  SELECT 'Event & Photography Services', 'Catering', 6 UNION ALL
  SELECT 'Event & Photography Services', 'Sound system & DJ', 7 UNION ALL
  SELECT 'Event & Photography Services', 'Event planning', 8
) s ON s.cat = c.name
WHERE c.parent_id IS NULL;

-- 9. Permissions for the app's own MySQL user (least privilege, as in database/README.md).
--    If your app user has a different name, change 'pakserve_app'@'localhost' below.
GRANT SELECT, INSERT, UPDATE, DELETE ON provider_hours  TO 'pakserve_app'@'localhost';
GRANT SELECT                         ON category_skills TO 'pakserve_app'@'localhost';   -- read-only list
GRANT SELECT, INSERT, DELETE         ON provider_skills TO 'pakserve_app'@'localhost';
GRANT SELECT, INSERT, UPDATE         ON profile_reports TO 'pakserve_app'@'localhost';   -- no DELETE: keep report history

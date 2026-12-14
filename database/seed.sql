-- =====================================================================
-- PakServe: Local Services Marketplace
-- File:    database/seed.sql
-- Purpose: Real starting data that the live site also needs:
--          10 parent service categories and 61 subcategories
--          (approved list, planning pack, 11 Dec 2026).
-- Contains NO users, NO passwords, NO personal data.
-- Demo accounts are loaded separately (scripts/seed-demo.js).
--
-- Safe to run again: each row is inserted only if it does not exist
-- yet, so a second run adds nothing and changes nothing.
-- Run after schema.sql, as root, in MySQL Workbench.
-- =====================================================================

USE pakserve_db;

START TRANSACTION;

-- ---------------------------------------------------------------------
-- 1. Parent categories (parent_id = NULL)
-- ---------------------------------------------------------------------
INSERT INTO categories (parent_id, name)
SELECT NULL, v.name
FROM (
  VALUES
    ROW('Home Repair & Maintenance'),
    ROW('Electrical Services'),
    ROW('Plumbing'),
    ROW('AC & Appliance Repair'),
    ROW('Cleaning Services'),
    ROW('Beauty & Personal Care'),
    ROW('Education & Tutoring'),
    ROW('IT & Computer Services'),
    ROW('Moving & Transportation'),
    ROW('Event & Photography Services')
) AS v (name)
WHERE NOT EXISTS (
  SELECT 1 FROM categories c
  WHERE c.parent_id IS NULL AND c.name = v.name
);

-- ---------------------------------------------------------------------
-- 2. Subcategories, linked to their parent by the parent's name
-- ---------------------------------------------------------------------
INSERT INTO categories (parent_id, name)
SELECT p.category_id, v.name
FROM (
  VALUES
    -- Home Repair & Maintenance (7)
    ROW('Home Repair & Maintenance', 'Carpenter'),
    ROW('Home Repair & Maintenance', 'Painter'),
    ROW('Home Repair & Maintenance', 'Mason & Tile Work'),
    ROW('Home Repair & Maintenance', 'Welder & Steel Work'),
    ROW('Home Repair & Maintenance', 'Glass & Aluminium Work'),
    ROW('Home Repair & Maintenance', 'Waterproofing & Seepage'),
    ROW('Home Repair & Maintenance', 'Handyman'),
    -- Electrical Services (6)
    ROW('Electrical Services', 'Electrician (Wiring & Fittings)'),
    ROW('Electrical Services', 'UPS & Inverter Installation'),
    ROW('Electrical Services', 'Solar Panel Installation & Repair'),
    ROW('Electrical Services', 'Generator Repair'),
    ROW('Electrical Services', 'CCTV Installation'),
    ROW('Electrical Services', 'Fan & Light Installation'),
    -- Plumbing (6)
    ROW('Plumbing', 'Plumber'),
    ROW('Plumbing', 'Water Tank Cleaning'),
    ROW('Plumbing', 'Water Pump & Motor Repair'),
    ROW('Plumbing', 'Geyser Installation & Repair'),
    ROW('Plumbing', 'Bathroom & Sanitary Fitting'),
    ROW('Plumbing', 'Drain & Sewer Cleaning'),
    -- AC & Appliance Repair (6)
    ROW('AC & Appliance Repair', 'AC Installation & Service'),
    ROW('AC & Appliance Repair', 'Refrigerator & Freezer Repair'),
    ROW('AC & Appliance Repair', 'Washing Machine Repair'),
    ROW('AC & Appliance Repair', 'Microwave & Oven Repair'),
    ROW('AC & Appliance Repair', 'LED TV Repair'),
    ROW('AC & Appliance Repair', 'Water Dispenser Repair'),
    -- Cleaning Services (6)
    ROW('Cleaning Services', 'Home Deep Cleaning'),
    ROW('Cleaning Services', 'Sofa & Carpet Cleaning'),
    ROW('Cleaning Services', 'Kitchen Cleaning'),
    ROW('Cleaning Services', 'Pest Control & Fumigation'),
    ROW('Cleaning Services', 'Post-Construction Cleaning'),
    ROW('Cleaning Services', 'Office Cleaning'),
    -- Beauty & Personal Care (6)
    ROW('Beauty & Personal Care', 'Bridal Makeup (Home Service)'),
    ROW('Beauty & Personal Care', 'Party Makeup'),
    ROW('Beauty & Personal Care', 'Mehndi Artist'),
    ROW('Beauty & Personal Care', 'Ladies Salon at Home'),
    ROW('Beauty & Personal Care', 'Barber at Home'),
    ROW('Beauty & Personal Care', 'Skin & Hair Care'),
    -- Education & Tutoring (7)
    ROW('Education & Tutoring', 'Primary Home Tutor'),
    ROW('Education & Tutoring', 'Matric / O-Level Tutor'),
    ROW('Education & Tutoring', 'FSc / A-Level Tutor'),
    ROW('Education & Tutoring', 'Quran Teacher'),
    ROW('Education & Tutoring', 'English Language Classes'),
    ROW('Education & Tutoring', 'Computer Courses'),
    ROW('Education & Tutoring', 'Entry Test Preparation (MDCAT / ECAT)'),
    -- IT & Computer Services (6)
    ROW('IT & Computer Services', 'Laptop & PC Repair'),
    ROW('IT & Computer Services', 'Mobile Phone Repair'),
    ROW('IT & Computer Services', 'Internet & Wi-Fi Setup'),
    ROW('IT & Computer Services', 'Software & Windows Installation'),
    ROW('IT & Computer Services', 'Printer Repair'),
    ROW('IT & Computer Services', 'Website & Graphic Design'),
    -- Moving & Transportation (5)
    ROW('Moving & Transportation', 'House Shifting'),
    ROW('Moving & Transportation', 'Office Shifting'),
    ROW('Moving & Transportation', 'Loader Pickup Hire'),
    ROW('Moving & Transportation', 'Packing Services'),
    ROW('Moving & Transportation', 'Driver on Call'),
    -- Event & Photography Services (6)
    ROW('Event & Photography Services', 'Event Photographer'),
    ROW('Event & Photography Services', 'Videographer'),
    ROW('Event & Photography Services', 'Catering'),
    ROW('Event & Photography Services', 'Tent & Decoration'),
    ROW('Event & Photography Services', 'Sound System & DJ'),
    ROW('Event & Photography Services', 'Event Planner')
) AS v (parent_name, name)
JOIN categories p
  ON p.parent_id IS NULL AND p.name = v.parent_name
WHERE NOT EXISTS (
  SELECT 1 FROM categories c
  WHERE c.parent_id = p.category_id AND c.name = v.name
);

COMMIT;

-- End of seed.sql
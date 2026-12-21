-- =====================================================================
-- PakServe migration 003: admin tools (22 Dec 2026)
-- Run with:  cd backend  &&  npm run db:migrate
--
-- Only ADDS to the database; nothing from schema.sql or 002 is removed.
--
--   service_listings + admin_hidden, admin_hidden_reason
--     An admin can take a listing off the site (FR-ADMIN-04). A hidden
--     listing is also switched off (is_active = FALSE), and the provider
--     cannot switch it back on until the admin shows it again.
--   bookings index on preferred_datetime (admin date filter, FR-ADMIN-05)
-- =====================================================================

ALTER TABLE service_listings
  ADD COLUMN admin_hidden        BOOLEAN      NOT NULL DEFAULT FALSE AFTER is_active,
  ADD COLUMN admin_hidden_reason VARCHAR(255) NULL AFTER admin_hidden,
  ADD CONSTRAINT chk_listings_admin_hidden CHECK (admin_hidden = FALSE OR is_active = FALSE);

ALTER TABLE bookings
  ADD INDEX idx_bookings_when (preferred_datetime);

-- =====================================================================
-- PakServe: Local Services Marketplace
-- File:     database/schema.sql
-- Purpose:  Creates the pakserve_db database and its 12 tables.
-- Target:   MySQL 8.4 LTS (InnoDB, utf8mb4)
-- Design:   "PakServe database design (Module 1)", approved 14 Dec 2026
--           Corrections CR-01 to CR-20, decisions D1 to D11.
--
-- How to run: open this file in MySQL Workbench and execute it once,
-- connected as root. It creates tables only; it contains no data,
-- no passwords and no user accounts.
--
-- Safety: this file never deletes anything. If the tables already
-- exist, MySQL stops with "Table ... already exists". To rebuild from
-- scratch, follow the reset steps in database/README.md.
-- =====================================================================

CREATE DATABASE IF NOT EXISTS pakserve_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;   -- full Unicode (Urdu too); case-insensitive text

USE pakserve_db;

-- ---------------------------------------------------------------------
-- 1. users: one row per account (consumer, provider or admin)
--    Supports FR-AUTH-01..08, FR-ADMIN-02. Suspension = is_active FALSE (CR-10).
-- ---------------------------------------------------------------------
CREATE TABLE users (
  user_id        INT           NOT NULL AUTO_INCREMENT,
  full_name      VARCHAR(100)  NOT NULL,
  email          VARCHAR(150)  NOT NULL,
  password_hash  VARCHAR(255)  NOT NULL,                       -- bcrypt hash only
  phone          VARCHAR(20)   NOT NULL,                       -- 03XXXXXXXXX
  role           ENUM('consumer','provider','admin') NOT NULL DEFAULT 'consumer',
  city           VARCHAR(50)   NOT NULL,                       -- from backend city list (D4)
  profile_photo  VARCHAR(255)  NULL,
  is_verified    BOOLEAN       NOT NULL DEFAULT FALSE,
  is_active      BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_users        PRIMARY KEY (user_id),
  CONSTRAINT uq_users_email  UNIQUE (email),
  CONSTRAINT chk_users_phone CHECK (REGEXP_LIKE(phone, '^03[0-9]{9}$')),   -- D6
  INDEX idx_users_city (city),
  INDEX idx_users_role (role)                                               -- D9
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 2. auth_tokens: email-verification and password-reset links (CR-05)
--    Only a SHA-256 hash of each token is stored. Supports FR-AUTH-03, 06.
-- ---------------------------------------------------------------------
CREATE TABLE auth_tokens (
  token_id    INT       NOT NULL AUTO_INCREMENT,
  user_id     INT       NOT NULL,
  purpose     ENUM('verify_email','reset_password') NOT NULL,
  token_hash  CHAR(64)  NOT NULL,
  expires_at  DATETIME  NOT NULL,
  used_at     DATETIME  NULL,                                  -- set once used
  created_at  DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_auth_tokens        PRIMARY KEY (token_id),
  CONSTRAINT uq_auth_tokens_hash   UNIQUE (token_hash),
  INDEX idx_auth_tokens_user (user_id, purpose),
  CONSTRAINT fk_auth_tokens_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 3. categories: two-level tree (parent_id NULL = parent category)
--    Supports FR-CAT-01..03. Deactivated, never deleted.
-- ---------------------------------------------------------------------
CREATE TABLE categories (
  category_id  INT           NOT NULL AUTO_INCREMENT,
  parent_id    INT           NULL,
  name         VARCHAR(80)   NOT NULL,
  icon         VARCHAR(255)  NULL,
  is_active    BOOLEAN       NOT NULL DEFAULT TRUE,
  CONSTRAINT pk_categories             PRIMARY KEY (category_id),
  CONSTRAINT uq_categories_parent_name UNIQUE (parent_id, name),            -- D9
  INDEX idx_categories_active (is_active),
  CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id)
    REFERENCES categories (category_id) ON DELETE RESTRICT                  -- D1
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 4. provider_profiles: professional details of a provider account
--    Supports FR-AUTH-02, FR-PROV-01..04, FR-ADMIN-03.
--    Changes: availability (CR-04), rejection_reason + reviewed_at (CR-06),
--    status without 'suspended' (CR-10), service_areas moved out (CR-02),
--    review_count added (D9).
-- ---------------------------------------------------------------------
CREATE TABLE provider_profiles (
  provider_id       INT           NOT NULL AUTO_INCREMENT,
  user_id           INT           NOT NULL,
  cnic              VARCHAR(15)   NOT NULL,                    -- 12345-1234567-1
  experience_years  INT           NOT NULL DEFAULT 0,
  description       TEXT          NULL,
  availability      VARCHAR(255)  NULL,
  status            ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  rejection_reason  VARCHAR(255)  NULL,
  approved_by       INT           NULL,                        -- admin who decided
  reviewed_at       DATETIME      NULL,
  avg_rating        DECIMAL(2,1)  NOT NULL DEFAULT 0.0,        -- cached
  review_count      INT           NOT NULL DEFAULT 0,          -- cached
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_provider_profiles        PRIMARY KEY (provider_id),
  CONSTRAINT uq_provider_profiles_user   UNIQUE (user_id),     -- 1 : 1 with users
  CONSTRAINT uq_provider_profiles_cnic   UNIQUE (cnic),
  INDEX idx_provider_profiles_status (status),
  CONSTRAINT chk_pp_cnic       CHECK (REGEXP_LIKE(cnic, '^[0-9]{5}-[0-9]{7}-[0-9]$')),  -- D6
  CONSTRAINT chk_pp_experience CHECK (experience_years BETWEEN 0 AND 60),
  CONSTRAINT chk_pp_rating     CHECK (avg_rating BETWEEN 0 AND 5),
  CONSTRAINT chk_pp_count      CHECK (review_count >= 0),
  CONSTRAINT chk_pp_rejection  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL),
  CONSTRAINT fk_pp_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT fk_pp_approved_by FOREIGN KEY (approved_by)
    REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 5. provider_categories: which subcategories a provider offers (CR-01)
--    Many-to-many link between provider_profiles and categories.
--    primary_provider_id is filled only on the primary row, and its UNIQUE
--    index allows one primary category per provider (D2).
-- ---------------------------------------------------------------------
CREATE TABLE provider_categories (
  provider_id          INT      NOT NULL,
  category_id          INT      NOT NULL,
  is_primary           BOOLEAN  NOT NULL DEFAULT FALSE,
  primary_provider_id  INT
    GENERATED ALWAYS AS (CASE WHEN is_primary THEN provider_id ELSE NULL END) VIRTUAL,
  CONSTRAINT pk_provider_categories PRIMARY KEY (provider_id, category_id),
  CONSTRAINT uq_pc_one_primary      UNIQUE (primary_provider_id),
  INDEX idx_pc_category (category_id),
  CONSTRAINT fk_pc_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE CASCADE,
  CONSTRAINT fk_pc_category FOREIGN KEY (category_id)
    REFERENCES categories (category_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 6. provider_service_areas: cities a provider serves (CR-02)
--    Replaces the old comma-separated service_areas column (true 1NF).
-- ---------------------------------------------------------------------
CREATE TABLE provider_service_areas (
  provider_id  INT          NOT NULL,
  city         VARCHAR(50)  NOT NULL,                          -- from city list (D4)
  CONSTRAINT pk_provider_service_areas PRIMARY KEY (provider_id, city),
  INDEX idx_psa_city (city),
  CONSTRAINT fk_psa_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 7. provider_portfolio: work photos (CR-03)
--    The maximum of 10 photos per provider is checked by the backend
--    in Module 5 (D3); SQL constraints cannot count rows.
-- ---------------------------------------------------------------------
CREATE TABLE provider_portfolio (
  image_id     INT           NOT NULL AUTO_INCREMENT,
  provider_id  INT           NOT NULL,
  file_path    VARCHAR(255)  NOT NULL,
  caption      VARCHAR(150)  NULL,
  created_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_provider_portfolio PRIMARY KEY (image_id),
  CONSTRAINT fk_portfolio_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 8. service_listings: services a provider offers, with PKR price range
--    Supports FR-PROV-02, FR-ADMIN-04. The UNIQUE (listing_id, provider_id)
--    key is the target of the bookings consistency key (D5).
-- ---------------------------------------------------------------------
CREATE TABLE service_listings (
  listing_id         INT            NOT NULL AUTO_INCREMENT,
  provider_id        INT            NOT NULL,
  category_id        INT            NOT NULL,                  -- a subcategory
  title              VARCHAR(120)   NOT NULL,
  description        TEXT           NULL,
  price_min          DECIMAL(10,2)  NOT NULL,
  price_max          DECIMAL(10,2)  NOT NULL,
  duration_estimate  VARCHAR(50)    NULL,
  is_active          BOOLEAN        NOT NULL DEFAULT TRUE,
  created_at         DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_service_listings          PRIMARY KEY (listing_id),
  CONSTRAINT uq_listings_listing_provider UNIQUE (listing_id, provider_id),  -- D5
  INDEX idx_listings_provider (provider_id),
  INDEX idx_listings_category (category_id),
  INDEX idx_listings_active (is_active),
  CONSTRAINT chk_listings_price_min CHECK (price_min >= 0),
  CONSTRAINT chk_listings_price_max CHECK (price_max >= price_min),
  CONSTRAINT fk_listings_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE CASCADE,
  CONSTRAINT fk_listings_category FOREIGN KEY (category_id)
    REFERENCES categories (category_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 9. bookings: one row per service request
--    Supports FR-BOOK-01..07, FR-ADMIN-05. cancelled_by + cancel_reason (CR-13).
--    A provider "Reject" is stored as cancelled, cancelled_by = 'provider'.
--    Status steps (pending -> accepted -> ...) are checked by the backend.
-- ---------------------------------------------------------------------
CREATE TABLE bookings (
  booking_id          INT           NOT NULL AUTO_INCREMENT,
  consumer_id         INT           NOT NULL,
  listing_id          INT           NOT NULL,
  provider_id         INT           NOT NULL,
  preferred_datetime  DATETIME      NOT NULL,
  service_address     VARCHAR(255)  NOT NULL,
  job_description     TEXT          NULL,
  status              ENUM('pending','accepted','in_progress','completed','cancelled')
                                    NOT NULL DEFAULT 'pending',
  cancelled_by        ENUM('consumer','provider') NULL,
  cancel_reason       VARCHAR(255)  NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP
                                    ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT pk_bookings PRIMARY KEY (booking_id),
  INDEX idx_bookings_status (status),
  INDEX idx_bookings_created (created_at),
  -- cancelled_by is filled if and only if the booking is cancelled
  CONSTRAINT chk_bookings_cancel_fields CHECK (
       (status =  'cancelled' AND cancelled_by IS NOT NULL)
    OR (status <> 'cancelled' AND cancelled_by IS NULL AND cancel_reason IS NULL)
  ),
  -- a provider must give a reason when cancelling or rejecting
  CONSTRAINT chk_bookings_provider_reason CHECK (
       cancelled_by IS NULL OR cancelled_by = 'consumer' OR cancel_reason IS NOT NULL
  ),
  CONSTRAINT fk_bookings_consumer FOREIGN KEY (consumer_id)
    REFERENCES users (user_id) ON DELETE RESTRICT,                          -- D1
  CONSTRAINT fk_bookings_listing FOREIGN KEY (listing_id, provider_id)
    REFERENCES service_listings (listing_id, provider_id) ON DELETE RESTRICT,  -- D5
  CONSTRAINT fk_bookings_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 10. reviews: at most one review per booking
--     Supports FR-REV-01..06, FR-ADMIN-08. Soft hiding (CR-07).
--     "Only after completion" and "only by the booking's consumer" are
--     checked by the backend in Module 9.
-- ---------------------------------------------------------------------
CREATE TABLE reviews (
  review_id          INT           NOT NULL AUTO_INCREMENT,
  booking_id         INT           NOT NULL,
  consumer_id        INT           NOT NULL,
  provider_id        INT           NOT NULL,
  rating             TINYINT       NOT NULL,
  comment            VARCHAR(500)  NULL,
  provider_response  VARCHAR(500)  NULL,
  is_hidden          BOOLEAN       NOT NULL DEFAULT FALSE,
  hidden_reason      VARCHAR(255)  NULL,
  hidden_by          INT           NULL,
  hidden_at          DATETIME      NULL,
  created_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_reviews         PRIMARY KEY (review_id),
  CONSTRAINT uq_reviews_booking UNIQUE (booking_id),           -- one review per booking
  INDEX idx_reviews_provider (provider_id),
  CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5),
  -- hidden reviews must say why, by whom and when; visible ones must not
  CONSTRAINT chk_reviews_hidden_fields CHECK (
       (is_hidden = TRUE  AND hidden_reason IS NOT NULL AND hidden_by IS NOT NULL AND hidden_at IS NOT NULL)
    OR (is_hidden = FALSE AND hidden_reason IS NULL     AND hidden_by IS NULL     AND hidden_at IS NULL)
  ),
  CONSTRAINT fk_reviews_booking FOREIGN KEY (booking_id)
    REFERENCES bookings (booking_id) ON DELETE RESTRICT,                     -- D1
  CONSTRAINT fk_reviews_consumer FOREIGN KEY (consumer_id)
    REFERENCES users (user_id) ON DELETE RESTRICT,                           -- D1
  CONSTRAINT fk_reviews_provider FOREIGN KEY (provider_id)
    REFERENCES provider_profiles (provider_id) ON DELETE RESTRICT,           -- D1
  -- RESTRICT is required here: MySQL forbids CASCADE/SET NULL on a column
  -- that is also used in a CHECK constraint (hidden_by is).
  CONSTRAINT fk_reviews_hidden_by FOREIGN KEY (hidden_by)
    REFERENCES users (user_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 11. notifications: in-platform alerts behind the bell icon
--     Supports FR-NOTIF-01, 03. Combined (user_id, is_read) index (D9).
-- ---------------------------------------------------------------------
CREATE TABLE notifications (
  notification_id     INT           NOT NULL AUTO_INCREMENT,
  user_id             INT           NOT NULL,
  type                VARCHAR(50)   NOT NULL,     -- booking_status, approval, review, account_status
  message             VARCHAR(255)  NOT NULL,
  is_read             BOOLEAN       NOT NULL DEFAULT FALSE,
  related_booking_id  INT           NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_notifications PRIMARY KEY (notification_id),
  INDEX idx_notifications_user_read (user_id, is_read),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_booking FOREIGN KEY (related_booking_id)
    REFERENCES bookings (booking_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 12. admin_audit_log: permanent record of admin actions (CR-08)
--     target_id has no foreign key: it can point at 5 different tables
--     (polymorphic reference). The app user may only SELECT and INSERT
--     here (D8); see database/README.md.
-- ---------------------------------------------------------------------
CREATE TABLE admin_audit_log (
  log_id       INT           NOT NULL AUTO_INCREMENT,
  admin_id     INT           NOT NULL,
  action       VARCHAR(50)   NOT NULL,     -- approve_provider, reject_provider, suspend_user, ...
  target_type  ENUM('user','provider','listing','review','category') NOT NULL,
  target_id    INT           NOT NULL,
  reason       VARCHAR(255)  NULL,
  created_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_admin_audit_log PRIMARY KEY (log_id),
  INDEX idx_audit_target (target_type, target_id),
  INDEX idx_audit_created (created_at),
  CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id)
    REFERENCES users (user_id) ON DELETE RESTRICT                           -- D1
) ENGINE=InnoDB;

-- End of schema: 12 tables.

-- =====================================================================
-- PakServe migration 004: payments (22 Dec 2026)
-- Run with:  cd backend  &&  npm run db:migrate
--
-- Only ADDS a table. One payment record per booking:
--   requested  the provider asked for the agreed amount (work started or done)
--   paid       paid online (JazzCash / Easypaisa) or the provider confirmed cash
--   cancelled  the provider withdrew the request (can ask again later)
-- Online payments run in SANDBOX (test) mode until a real merchant
-- account is connected (PAYMENT_MODE in backend/.env). No card or
-- wallet secrets are stored: only the last 4 digits of the wallet.
-- =====================================================================

CREATE TABLE payments (
  payment_id     INT            NOT NULL AUTO_INCREMENT,
  booking_id     INT            NOT NULL,
  amount         DECIMAL(10,2)  NOT NULL,
  status         ENUM('requested','paid','cancelled') NOT NULL DEFAULT 'requested',
  method         ENUM('jazzcash','easypaisa','cash') NULL,
  platform_fee   DECIMAL(10,2)  NOT NULL DEFAULT 0,
  is_test        BOOLEAN        NOT NULL DEFAULT FALSE,   -- paid through the sandbox
  gateway_ref    VARCHAR(40)    NULL,
  wallet_last4   CHAR(4)        NULL,
  requested_at   DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at        DATETIME       NULL,
  updated_at     DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT pk_payments PRIMARY KEY (payment_id),
  CONSTRAINT uq_payments_booking UNIQUE (booking_id),
  CONSTRAINT uq_payments_gateway_ref UNIQUE (gateway_ref),
  INDEX idx_payments_status (status),
  CONSTRAINT chk_payments_amount CHECK (amount BETWEEN 100 AND 500000),
  CONSTRAINT chk_payments_fee CHECK (platform_fee >= 0 AND platform_fee <= amount),
  -- paid <=> method and time are known
  CONSTRAINT chk_payments_paid CHECK (
       (status = 'paid' AND method IS NOT NULL AND paid_at IS NOT NULL)
    OR (status <> 'paid' AND method IS NULL AND paid_at IS NULL AND gateway_ref IS NULL)
  ),
  -- cash never goes through a gateway
  CONSTRAINT chk_payments_cash CHECK (method IS NULL OR method <> 'cash' OR (gateway_ref IS NULL AND platform_fee = 0)),
  CONSTRAINT fk_payments_booking FOREIGN KEY (booking_id)
    REFERENCES bookings (booking_id) ON DELETE CASCADE
) ENGINE=InnoDB;

GRANT SELECT, INSERT, UPDATE ON payments TO 'pakserve_app'@'localhost';   -- no DELETE: keep payment history

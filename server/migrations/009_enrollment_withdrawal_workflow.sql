-- Migration 009: Student Dropout & Course Withdrawal Management (Phase 1)
-- Safe, additive, and idempotent. Preserves all existing records, fee_payments rows, and unique indexes.

BEGIN;

-- 1. Extend enrollments with lifecycle & withdrawal metadata
-- lifecycle_status represents course participation (independent of payment status in enrollments.status).
ALTER TABLE enrollments
  ADD COLUMN IF NOT EXISTS admission_id INTEGER REFERENCES admissions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lifecycle_status VARCHAR(30) NOT NULL DEFAULT 'Active',
  ADD COLUMN IF NOT EXISTS withdrawal_date DATE,
  ADD COLUMN IF NOT EXISTS withdrawal_reason VARCHAR(120),
  ADD COLUMN IF NOT EXISTS withdrawal_remarks TEXT,
  ADD COLUMN IF NOT EXISTS withdrawal_approval_status VARCHAR(30),
  ADD COLUMN IF NOT EXISTS withdrawal_requested_by INTEGER REFERENCES crm_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS withdrawal_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS withdrawal_approved_by INTEGER REFERENCES crm_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS withdrawal_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS fee_waiver_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS policy_adjusted_due NUMERIC(12,2);

COMMENT ON COLUMN enrollments.lifecycle_status IS
  'Course participation lifecycle status (Active, On Hold, Dropped, Transferred, Completed), independent of payment status.';
COMMENT ON COLUMN enrollments.status IS
  'Legacy/payment-oriented enrollment status preserved for backward compatibility.';

-- Idempotent CHECK constraints
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_enrollments_lifecycle_status'
  ) THEN
    ALTER TABLE enrollments
      ADD CONSTRAINT chk_enrollments_lifecycle_status
      CHECK (lifecycle_status IN ('Active', 'On Hold', 'Dropped', 'Transferred', 'Completed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_enrollments_withdrawal_approval_status'
  ) THEN
    ALTER TABLE enrollments
      ADD CONSTRAINT chk_enrollments_withdrawal_approval_status
      CHECK (
        withdrawal_approval_status IS NULL
        OR withdrawal_approval_status IN ('Pending', 'Approved', 'Rejected')
      );
  END IF;
END $$;

-- Non-unique supporting indexes for joins, batch occupancy, and analytics
CREATE INDEX IF NOT EXISTS idx_enrollments_admission_id
  ON enrollments (admission_id) WHERE admission_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_enrollments_lifecycle_status
  ON enrollments (lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_enrollments_batch_lifecycle
  ON enrollments (batch_id, lifecycle_status);

-- 2. Exact backfill of admission_id ONLY where students.admission_no matches admissions.admission_no
-- Unmatched records remain NULL (no fuzzy/guessed matching).
UPDATE enrollments e
SET admission_id = a.id
FROM students s
JOIN admissions a ON a.admission_no = s.admission_no
WHERE e.student_id = s.id
  AND e.admission_id IS NULL
  AND s.admission_no IS NOT NULL
  AND s.admission_no <> '';

-- 3. Immutable financial adjustments ledger (append-only; preserves fee_payments & its unique indexes)
CREATE TABLE IF NOT EXISTS enrollment_financial_adjustments (
  id SERIAL PRIMARY KEY,
  enrollment_id INTEGER NOT NULL REFERENCES enrollments(id) ON DELETE RESTRICT,
  student_id INTEGER REFERENCES students(id) ON DELETE RESTRICT,
  entry_type VARCHAR(20) NOT NULL CHECK (entry_type IN ('REFUND', 'WAIVER', 'ADJUSTMENT')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  previous_due NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  adjusted_due NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payment_mode VARCHAR(50),
  reference_no VARCHAR(80) UNIQUE,
  idempotency_key VARCHAR(120),
  reason VARCHAR(200),
  notes TEXT,
  created_by INTEGER REFERENCES crm_users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_efa_enrollment_id
  ON enrollment_financial_adjustments (enrollment_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_efa_idempotency_key
  ON enrollment_financial_adjustments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Database-level immutability trigger (blocks UPDATE and DELETE on enrollment_financial_adjustments)
CREATE OR REPLACE FUNCTION fn_prevent_efa_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'enrollment_financial_adjustments is append-only; % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_efa_immutable ON enrollment_financial_adjustments;
CREATE TRIGGER trg_efa_immutable
  BEFORE UPDATE OR DELETE ON enrollment_financial_adjustments
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_efa_mutation();

-- 4. Configurable institute settings (e.g. Director approval requirement for withdrawals)
CREATE TABLE IF NOT EXISTS crm_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_by INTEGER REFERENCES crm_users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO crm_settings (setting_key, setting_value)
VALUES ('require_director_withdrawal_approval', 'true')
ON CONFLICT (setting_key) DO NOTHING;

-- 5. Grant least-privilege runtime access to crm_app_user (when role exists)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
    GRANT SELECT, INSERT ON TABLE enrollment_financial_adjustments TO crm_app_user;
    GRANT USAGE, SELECT ON SEQUENCE enrollment_financial_adjustments_id_seq TO crm_app_user;
    GRANT SELECT ON TABLE crm_settings TO crm_app_user;
  END IF;
END $$;

COMMIT;

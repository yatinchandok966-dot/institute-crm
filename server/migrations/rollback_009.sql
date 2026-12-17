-- Rollback 009: Student Dropout & Course Withdrawal Management (Phase 1)
--
-- WHEN ROLLBACK IS SAFE:
--   - Safe ONLY during Phase 1 (before Phase 2 writes any rows to enrollment_financial_adjustments).
--   - Once enrollment_financial_adjustments contains any records, this script intentionally ABORTS
--     to prevent accidental deletion of financial refund/waiver/adjustment audit data.
--   - In production after Phase 2 has recorded adjustments, use a Neon snapshot restore or
--     forward-fix migration instead of dropping tables.

BEGIN;

DO $$
DECLARE
  adj_count INTEGER := 0;
BEGIN
  IF to_regclass('public.enrollment_financial_adjustments') IS NOT NULL THEN
    SELECT COUNT(*) INTO adj_count FROM enrollment_financial_adjustments;
    IF adj_count > 0 THEN
      RAISE EXCEPTION 'Rollback aborted: enrollment_financial_adjustments contains % immutable ledger row(s). Cannot drop financial audit data.', adj_count;
    END IF;
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_efa_immutable ON enrollment_financial_adjustments;
DROP FUNCTION IF EXISTS fn_prevent_efa_mutation();
DROP TABLE IF EXISTS enrollment_financial_adjustments;
DROP TABLE IF EXISTS crm_settings;

DROP INDEX IF EXISTS idx_enrollments_admission_id;
DROP INDEX IF EXISTS idx_enrollments_lifecycle_status;
DROP INDEX IF EXISTS idx_enrollments_batch_lifecycle;

ALTER TABLE enrollments
  DROP CONSTRAINT IF EXISTS chk_enrollments_lifecycle_status,
  DROP CONSTRAINT IF EXISTS chk_enrollments_withdrawal_approval_status,
  DROP COLUMN IF EXISTS admission_id,
  DROP COLUMN IF EXISTS lifecycle_status,
  DROP COLUMN IF EXISTS withdrawal_date,
  DROP COLUMN IF EXISTS withdrawal_reason,
  DROP COLUMN IF EXISTS withdrawal_remarks,
  DROP COLUMN IF EXISTS withdrawal_approval_status,
  DROP COLUMN IF EXISTS withdrawal_requested_by,
  DROP COLUMN IF EXISTS withdrawal_requested_at,
  DROP COLUMN IF EXISTS withdrawal_approved_by,
  DROP COLUMN IF EXISTS withdrawal_approved_at,
  DROP COLUMN IF EXISTS refund_amount,
  DROP COLUMN IF EXISTS fee_waiver_amount,
  DROP COLUMN IF EXISTS policy_adjusted_due;

COMMIT;

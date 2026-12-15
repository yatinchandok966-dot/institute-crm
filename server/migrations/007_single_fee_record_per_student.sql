-- 007_single_fee_record_per_student.sql
-- 1. Allow updating fee_payments so each student has a single consolidated fee record
-- 2. Rename amount -> fees_paid and add total_fees
-- 3. Deduplicate existing fee_payments rows to 1 per enrollment_id and enforce uniqueness

BEGIN;

-- Drop immutability trigger so student fee records can be updated in place
DROP TRIGGER IF EXISTS trg_fee_payments_immutable ON fee_payments;

-- Grant UPDATE on fee_payments to runtime role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
    GRANT SELECT, INSERT, UPDATE ON fee_payments TO crm_app_user;
  END IF;
END
$$;

-- Rename amount -> fees_paid
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'fee_payments' AND column_name = 'amount'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'fee_payments' AND column_name = 'fees_paid'
  ) THEN
    ALTER TABLE fee_payments RENAME COLUMN amount TO fees_paid;
  END IF;
END
$$;

-- Add total_fees column
ALTER TABLE fee_payments
  ADD COLUMN IF NOT EXISTS total_fees NUMERIC(10, 2);

-- Deduplicate existing fee_payments rows to keep only the latest row per enrollment_id
DELETE FROM fee_payments
WHERE enrollment_id IS NOT NULL
  AND id NOT IN (
    SELECT MAX(id)
    FROM fee_payments
    WHERE enrollment_id IS NOT NULL
    GROUP BY enrollment_id
  );

-- Backfill total_fees, fees_paid, remaining_fees, and student snapshots from enrollments/students/courses
UPDATE fee_payments f
SET
  total_fees = sub.net_total,
  fees_paid = sub.paid_fee,
  remaining_fees = sub.due_fee,
  student_id_code_snapshot = COALESCE(f.student_id_code_snapshot, sub.student_id_code),
  student_name_snapshot = COALESCE(f.student_name_snapshot, sub.student_name),
  course_snapshot = COALESCE(f.course_snapshot, sub.course_name)
FROM (
  SELECT
    e.id AS enrollment_id,
    GREATEST(0, COALESCE(NULLIF(e.total_fee, 0), c.fee_amount, 0) - COALESCE(e.discount, 0)) AS net_total,
    COALESCE(e.paid_fee, 0) AS paid_fee,
    COALESCE(e.due_fee, GREATEST(0, COALESCE(NULLIF(e.total_fee, 0), c.fee_amount, 0) - COALESCE(e.discount, 0) - COALESCE(e.paid_fee, 0))) AS due_fee,
    s.student_id_code,
    CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
    COALESCE(NULLIF(s.course, ''), c.name) AS course_name
  FROM enrollments e
  JOIN students s ON e.student_id = s.id
  LEFT JOIN courses c ON e.course_id = c.id
) sub
WHERE f.enrollment_id = sub.enrollment_id;

-- Enforce 1 record per enrollment_id
CREATE UNIQUE INDEX IF NOT EXISTS idx_fee_payments_unique_enrollment
  ON fee_payments (enrollment_id)
  WHERE enrollment_id IS NOT NULL;

-- Also deduplicate & enforce 1 record per student_id_code_snapshot when enrollment_id is NULL
DELETE FROM fee_payments
WHERE enrollment_id IS NULL
  AND student_id_code_snapshot IS NOT NULL
  AND id NOT IN (
    SELECT MAX(id)
    FROM fee_payments
    WHERE enrollment_id IS NULL
      AND student_id_code_snapshot IS NOT NULL
    GROUP BY student_id_code_snapshot
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_fee_payments_unique_student_code
  ON fee_payments (student_id_code_snapshot)
  WHERE enrollment_id IS NULL AND student_id_code_snapshot IS NOT NULL;

COMMIT;

-- Rollback for Migration 004: Re-grant DELETE on business tables and restore ON DELETE CASCADE
-- Run with DATABASE_URL_ADMIN only. Never run in production app runtime.

BEGIN;

GRANT DELETE ON students, admissions, enrollments, leads, courses, batches, trainers
  TO crm_app_user;

ALTER TABLE enrollments
  DROP CONSTRAINT IF EXISTS enrollments_student_id_fkey,
  ADD CONSTRAINT enrollments_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;

ALTER TABLE fee_payments
  DROP CONSTRAINT IF EXISTS fee_payments_enrollment_id_fkey;

COMMIT;

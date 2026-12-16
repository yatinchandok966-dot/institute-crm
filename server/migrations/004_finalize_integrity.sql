-- Migration 004: Finalize Financial Integrity & Revoke Hard-Delete Privileges
-- DO NOT RUN until Phase 4 (soft deletes) is deployed and verified stable (48h soak).
-- Run as DATABASE_URL_ADMIN (neondb_owner) only.

BEGIN;

-- Replace ON DELETE CASCADE on enrollments.student_id with ON DELETE RESTRICT
ALTER TABLE enrollments
  DROP CONSTRAINT IF EXISTS enrollments_student_id_fkey,
  ADD CONSTRAINT enrollments_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE RESTRICT;

-- Add ON DELETE RESTRICT FK on fee_payments.enrollment_id
ALTER TABLE fee_payments
  DROP CONSTRAINT IF EXISTS fee_payments_enrollment_id_fkey,
  ADD CONSTRAINT fee_payments_enrollment_id_fkey
    FOREIGN KEY (enrollment_id) REFERENCES enrollments(id) ON DELETE RESTRICT;

-- Revoke DELETE on business tables from crm_app_user
REVOKE DELETE ON
  students, admissions, enrollments, leads, courses, batches, trainers
  FROM crm_app_user;

COMMIT;

-- Migration 002: Additive Soft-Delete & Financial Snapshot Columns
-- Strictly additive: NO FK changes, NO constraint changes, NO privilege revocations.
-- Compatible with Phase 1A-3 code. Run as DATABASE_URL_ADMIN (neondb_owner) only.

BEGIN;

ALTER TABLE students
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by INT;

ALTER TABLE admissions
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by INT;

ALTER TABLE enrollments
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by INT;

ALTER TABLE leads
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by INT,
  ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ;

ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by INT;

ALTER TABLE batches
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by INT;

ALTER TABLE trainers
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by INT;

ALTER TABLE fee_payments
  ADD COLUMN IF NOT EXISTS entry_type VARCHAR(20) DEFAULT 'PAYMENT',
  ADD COLUMN IF NOT EXISTS reference_payment_id INT,
  ADD COLUMN IF NOT EXISTS student_id_code_snapshot VARCHAR(50),
  ADD COLUMN IF NOT EXISTS student_name_snapshot VARCHAR(120),
  ADD COLUMN IF NOT EXISTS course_snapshot VARCHAR(150);

COMMIT;

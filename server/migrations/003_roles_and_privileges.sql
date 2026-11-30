-- Migration 003: Least-Privilege Roles, Privileges, Default Privileges, and RLS Policies
-- Run as DATABASE_URL_ADMIN (neondb_owner) only.
-- After running, set passwords via:
--   ALTER ROLE crm_app_user WITH PASSWORD '<strong-random-password>';
--   ALTER ROLE crm_backup_user WITH PASSWORD '<strong-random-password>';

BEGIN;

-- 1. Create roles if they do not exist
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
    CREATE ROLE crm_app_user WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_backup_user') THEN
    CREATE ROLE crm_backup_user WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT BYPASSRLS;
  ELSE
    ALTER ROLE crm_backup_user WITH BYPASSRLS;
  END IF;
END
$$;

-- 2. Revoke default PUBLIC privileges
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

-- 3. Grant schema usage
GRANT USAGE ON SCHEMA public TO crm_app_user;
GRANT USAGE ON SCHEMA public TO crm_backup_user;

-- 4. Runtime role (crm_app_user) table grants
-- Note: DELETE on business tables is temporarily retained for Phase 1A-3 compatibility and revoked in 004.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  leads, lead_notes, lead_call_history, admissions, students, courses, batches, trainers, enrollments
  TO crm_app_user;

-- Append-only tables (no UPDATE or DELETE)
GRANT SELECT, INSERT ON fee_payments, audit_logs, security_events TO crm_app_user;

-- Auth & session tables
GRANT SELECT, INSERT, UPDATE ON crm_users, crm_sessions, mfa_challenges, crm_user_recovery_codes TO crm_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limit_buckets TO crm_app_user;

-- Sequences & narrow pre-auth function
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
GRANT EXECUTE ON FUNCTION auth_get_user_by_email(TEXT) TO crm_app_user;

-- 5. Backup role (crm_backup_user) strictly read-only grants (with BYPASSRLS)
GRANT SELECT ON ALL TABLES IN SCHEMA public TO crm_backup_user;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_backup_user;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM crm_backup_user;

-- 6. Default privileges for future objects created by neondb_owner
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC;

ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT ON TABLES TO crm_backup_user;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO crm_backup_user;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLES FROM crm_backup_user;

-- 7. Row-Level Security (RLS) on sensitive tables
ALTER TABLE crm_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_users FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_users_select ON crm_users;
CREATE POLICY crm_users_select ON crm_users FOR SELECT TO crm_app_user
  USING (
    current_setting('app.user_role', true) = 'director'
    OR id = NULLIF(current_setting('app.user_id', true), '')::int
  );

DROP POLICY IF EXISTS crm_users_update ON crm_users;
CREATE POLICY crm_users_update ON crm_users FOR UPDATE TO crm_app_user
  USING (
    current_setting('app.user_role', true) = 'director'
    OR id = NULLIF(current_setting('app.user_id', true), '')::int
  )
  WITH CHECK (
    current_setting('app.user_role', true) = 'director'
    OR id = NULLIF(current_setting('app.user_id', true), '')::int
  );

DROP POLICY IF EXISTS crm_users_insert ON crm_users;
CREATE POLICY crm_users_insert ON crm_users FOR INSERT TO crm_app_user
  WITH CHECK (current_setting('app.user_role', true) = 'director');

ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE students FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS students_access ON students;
CREATE POLICY students_access ON students FOR ALL TO crm_app_user
  USING (
    current_setting('app.user_role', true) IN ('director', 'counselor')
    OR (
      current_setting('app.user_role', true) = 'trainer'
      AND id IN (
        SELECT e.student_id FROM enrollments e
        JOIN batches b ON e.batch_id = b.id
        JOIN trainers t ON LOWER(TRIM(b.instructor_name)) = LOWER(TRIM(t.name))
        WHERE t.id = NULLIF(current_setting('app.trainer_id', true), '')::int
      )
    )
  );

ALTER TABLE admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE admissions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admissions_access ON admissions;
CREATE POLICY admissions_access ON admissions FOR ALL TO crm_app_user
  USING (current_setting('app.user_role', true) IN ('director', 'counselor'));

ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS enrollments_access ON enrollments;
CREATE POLICY enrollments_access ON enrollments FOR ALL TO crm_app_user
  USING (
    current_setting('app.user_role', true) IN ('director', 'counselor')
    OR (
      current_setting('app.user_role', true) = 'trainer'
      AND batch_id IN (
        SELECT b.id FROM batches b
        JOIN trainers t ON LOWER(TRIM(b.instructor_name)) = LOWER(TRIM(t.name))
        WHERE t.id = NULLIF(current_setting('app.trainer_id', true), '')::int
      )
    )
  );

ALTER TABLE fee_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_payments FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fee_payments_access ON fee_payments;
CREATE POLICY fee_payments_access ON fee_payments FOR ALL TO crm_app_user
  USING (current_setting('app.user_role', true) IN ('director', 'counselor'));

COMMIT;

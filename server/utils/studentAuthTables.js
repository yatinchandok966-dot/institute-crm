import { pool } from '../db.js';

let studentAuthEnsured = false;
let ensurePromise = null;

export const STUDENT_AUTH_TABLES_SQL = `
DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'crm_users'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%role%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE crm_users DROP CONSTRAINT %I', c_name);
  END IF;
END
$$;

ALTER TABLE crm_users
  ADD CONSTRAINT crm_users_role_check
  CHECK (role IN ('director', 'counselor', 'trainer', 'student'));

ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS student_id INT REFERENCES students(id) ON DELETE SET NULL;
ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_users_student_id_unique
  ON crm_users(student_id)
  WHERE student_id IS NOT NULL;

ALTER TABLE students ADD COLUMN IF NOT EXISTS activation_email_status VARCHAR(30) DEFAULT 'pending';
ALTER TABLE students ADD COLUMN IF NOT EXISTS activation_email_sent_at TIMESTAMPTZ;
ALTER TABLE students ADD COLUMN IF NOT EXISTS activation_email_error TEXT;

CREATE TABLE IF NOT EXISTS student_activation_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id INT NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_by INT REFERENCES crm_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_student_activation_tokens_user
  ON student_activation_tokens(user_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_activation_tokens_student
  ON student_activation_tokens(student_id, created_at DESC);
`;

export async function ensureStudentAuthTables() {
  if (studentAuthEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      const checkRes = await pool.query(`
        SELECT
          EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'crm_users' AND column_name = 'student_id'
          ) AS has_student_id,
          EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'student_activation_tokens'
          ) AS has_tokens_table
      `);
      if (checkRes.rows[0]?.has_student_id && checkRes.rows[0]?.has_tokens_table) {
        studentAuthEnsured = true;
        return true;
      }

      await pool.query(STUDENT_AUTH_TABLES_SQL);
      await pool
        .query(`
          DO $$
          BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
              GRANT SELECT, INSERT, UPDATE ON student_activation_tokens TO crm_app_user;
              GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
            END IF;
          END
          $$;
        `)
        .catch(() => null);
      studentAuthEnsured = true;
      return true;
    } catch (err) {
      try {
        await pool.query('SELECT 1 FROM student_activation_tokens LIMIT 1');
        studentAuthEnsured = true;
        return true;
      } catch {
        console.warn('Student auth tables check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

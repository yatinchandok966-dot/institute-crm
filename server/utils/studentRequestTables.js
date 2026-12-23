import { pool } from '../db.js';

let studentRequestTablesEnsured = false;
let ensurePromise = null;

export const STUDENT_REQUEST_CATEGORIES = [
  'Batch Change',
  'Course Change',
  'Dropout',
  'Timetable Rescheduling',
  'Profile Correction',
  'Fee-related Query',
  'General Query',
];

export const STUDENT_REQUEST_STATUSES = [
  'Pending',
  'Under Review',
  'Approved',
  'Rejected',
  'Resolved',
];

export const STUDENT_REQUEST_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS student_requests (
  id SERIAL PRIMARY KEY,
  request_code VARCHAR(50) NOT NULL UNIQUE,
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  category VARCHAR(80) NOT NULL CHECK (
    category IN (
      'Batch Change',
      'Course Change',
      'Dropout',
      'Timetable Rescheduling',
      'Profile Correction',
      'Fee-related Query',
      'General Query'
    )
  ),
  subject VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending' CHECK (
    status IN ('Pending', 'Under Review', 'Approved', 'Rejected', 'Resolved')
  ),
  admin_response TEXT,
  admin_remarks TEXT,
  reviewed_by INT REFERENCES crm_users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_requests_student
  ON student_requests(student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_requests_status
  ON student_requests(status, created_at DESC);
`;

export async function ensureStudentRequestTables() {
  if (studentRequestTablesEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      const checkRes = await pool.query(`
        SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'student_requests'
        ) AS has_requests
      `);
      if (checkRes.rows[0]?.has_requests) {
        studentRequestTablesEnsured = true;
        return true;
      }

      await pool.query(STUDENT_REQUEST_TABLES_SQL);
      await pool
        .query(`
          DO $$
          BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
              GRANT SELECT, INSERT, UPDATE ON student_requests TO crm_app_user;
              GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
            END IF;
          END
          $$;
        `)
        .catch(() => null);

      studentRequestTablesEnsured = true;
      return true;
    } catch (err) {
      try {
        await pool.query('SELECT 1 FROM student_requests LIMIT 1');
        studentRequestTablesEnsured = true;
        return true;
      } catch {
        console.warn('Student request tables check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

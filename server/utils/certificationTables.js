import { pool } from '../db.js';

let certificationTablesEnsured = false;
let ensurePromise = null;

export const CERTIFICATION_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS student_certificates (
  id SERIAL PRIMARY KEY,
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  enrollment_id INT REFERENCES enrollments(id) ON DELETE SET NULL,
  course_id INT REFERENCES courses(id) ON DELETE SET NULL,
  course_name VARCHAR(255) NOT NULL,
  certificate_code VARCHAR(80) NOT NULL UNIQUE,
  certificate_type VARCHAR(100) NOT NULL DEFAULT 'Course Completion',
  status VARCHAR(30) NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued', 'Revoked')),
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  issued_by INT REFERENCES crm_users(id) ON DELETE SET NULL,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_certificate_requests (
  id SERIAL PRIMARY KEY,
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  enrollment_id INT REFERENCES enrollments(id) ON DELETE SET NULL,
  course_id INT REFERENCES courses(id) ON DELETE SET NULL,
  course_name VARCHAR(255) NOT NULL,
  certificate_type VARCHAR(100) NOT NULL DEFAULT 'Course Completion',
  remarks TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  admin_response TEXT,
  reviewed_by INT REFERENCES crm_users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  certificate_id INT REFERENCES student_certificates(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_certificates_student
  ON student_certificates(student_id, issue_date DESC);

CREATE INDEX IF NOT EXISTS idx_student_cert_requests_student
  ON student_certificate_requests(student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_cert_requests_status
  ON student_certificate_requests(status, created_at DESC);
`;

export async function ensureCertificationTables() {
  if (certificationTablesEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      const checkRes = await pool.query(`
        SELECT
          EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'student_certificates') AS has_certs,
          EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'student_certificate_requests') AS has_requests
      `);
      const row = checkRes.rows[0] || {};
      if (row.has_certs && row.has_requests) {
        certificationTablesEnsured = true;
        return true;
      }

      await pool.query(CERTIFICATION_TABLES_SQL);
      await pool
        .query(`
          DO $$
          BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
              GRANT SELECT, INSERT, UPDATE ON student_certificates TO crm_app_user;
              GRANT SELECT, INSERT, UPDATE ON student_certificate_requests TO crm_app_user;
              GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
            END IF;
          END
          $$;
        `)
        .catch(() => null);

      certificationTablesEnsured = true;
      return true;
    } catch (err) {
      try {
        await pool.query('SELECT 1 FROM student_certificates LIMIT 1');
        await pool.query('SELECT 1 FROM student_certificate_requests LIMIT 1');
        certificationTablesEnsured = true;
        return true;
      } catch {
        console.warn('Certification tables check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

import { pool } from '../db.js';

let collegeSchemaEnsured = false;
let ensurePromise = null;

export const COLLEGE_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS partner_colleges (
  id SERIAL PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  code VARCHAR(50),
  college_type VARCHAR(60) NOT NULL DEFAULT 'Engineering',
  city VARCHAR(100),
  state VARCHAR(100),
  address TEXT,
  contact_person VARCHAR(120),
  contact_designation VARCHAR(100),
  contact_phone VARCHAR(30),
  contact_email VARCHAR(150),
  website VARCHAR(200),
  partnership_status VARCHAR(40) NOT NULL DEFAULT 'Active',
  mou_signed_date DATE,
  student_strength INT DEFAULT 0,
  assigned_coordinator VARCHAR(120) NOT NULL DEFAULT 'Admissions Desk',
  notes TEXT,
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS college_visits (
  id SERIAL PRIMARY KEY,
  college_id INT NOT NULL REFERENCES partner_colleges(id) ON DELETE CASCADE,
  visit_title VARCHAR(180) NOT NULL,
  visit_type VARCHAR(60) NOT NULL DEFAULT 'Seminar / Workshop',
  visit_date DATE NOT NULL,
  visit_time VARCHAR(40),
  visitor_name VARCHAR(120) NOT NULL DEFAULT 'Admissions Desk',
  target_course VARCHAR(150),
  status VARCHAR(30) NOT NULL DEFAULT 'Scheduled',
  expected_students INT DEFAULT 0,
  leads_generated INT DEFAULT 0,
  outcome_notes TEXT,
  next_follow_up_date DATE,
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_college_visits_college_date
  ON college_visits(college_id, visit_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_college_visits_status_date
  ON college_visits(status, visit_date ASC);
`;

export async function ensureCollegeTables() {
  if (collegeSchemaEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await pool.query(COLLEGE_TABLES_SQL);
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON partner_colleges, college_visits TO crm_app_user;
            GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
          END IF;
        END
        $$;
      `).catch(() => null);
      collegeSchemaEnsured = true;
      return true;
    } catch (err) {
      try {
        await pool.query('SELECT 1 FROM partner_colleges LIMIT 1');
        await pool.query('SELECT 1 FROM college_visits LIMIT 1');
        collegeSchemaEnsured = true;
        return true;
      } catch {
        console.warn('College tables check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

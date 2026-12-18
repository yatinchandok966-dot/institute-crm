import { pool } from '../db.js';

let demoSchemaEnsured = false;
let ensurePromise = null;

export const DEMO_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS demo_classes (
  id SERIAL PRIMARY KEY,
  lead_id INT REFERENCES leads(id) ON DELETE SET NULL,
  lead_name VARCHAR(150) NOT NULL,
  lead_phone VARCHAR(30),
  lead_email VARCHAR(150),
  interested_course VARCHAR(150),
  assigned_counsellor VARCHAR(120) NOT NULL DEFAULT 'Admissions Desk',
  trainer_id INT REFERENCES trainers(id) ON DELETE SET NULL,
  trainer_name VARCHAR(120) NOT NULL DEFAULT 'Unassigned',
  demo_date DATE NOT NULL,
  demo_time VARCHAR(40) NOT NULL DEFAULT '11:00 AM',
  demo_mode VARCHAR(20) NOT NULL DEFAULT 'Online',
  meeting_location VARCHAR(255),
  demo_status VARCHAR(30) NOT NULL DEFAULT 'Scheduled',
  interest_level VARCHAR(20) NOT NULL DEFAULT 'Warm',
  trainer_feedback TEXT,
  recommended_course VARCHAR(150),
  next_follow_up_date DATE,
  batch_transfer_request BOOLEAN NOT NULL DEFAULT FALSE,
  batch_transfer_notes TEXT,
  admission_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
  feedback_submitted_at TIMESTAMPTZ,
  feedback_by_user_id INT,
  feedback_by_name VARCHAR(120),
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_demo_classes_trainer
  ON demo_classes(trainer_id, demo_date DESC);

CREATE INDEX IF NOT EXISTS idx_demo_classes_lead
  ON demo_classes(lead_id);

CREATE INDEX IF NOT EXISTS idx_demo_classes_counsellor
  ON demo_classes(assigned_counsellor);
`;

export async function ensureDemoTables() {
  if (demoSchemaEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await pool.query(DEMO_TABLES_SQL);
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON demo_classes TO crm_app_user;
            GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
          END IF;
        END
        $$;
      `).catch(() => null);
      demoSchemaEnsured = true;
      return true;
    } catch (err) {
      try {
        await pool.query('SELECT 1 FROM demo_classes LIMIT 1');
        demoSchemaEnsured = true;
        return true;
      } catch {
        console.warn('Demo classes table check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

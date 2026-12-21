import { pool } from '../db.js';

let demoSchemaEnsured = false;
let ensurePromise = null;

export const DEMO_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS demo_classes (
  id SERIAL PRIMARY KEY,
  demo_code VARCHAR(40),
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
  start_time VARCHAR(10) NOT NULL DEFAULT '11:00',
  end_time VARCHAR(10) NOT NULL DEFAULT '12:00',
  duration_minutes INT NOT NULL DEFAULT 60,
  demo_mode VARCHAR(20) NOT NULL DEFAULT 'Online',
  session_type VARCHAR(20) NOT NULL DEFAULT 'Individual',
  meeting_location VARCHAR(255),
  classroom VARCHAR(100),
  branch VARCHAR(100),
  capacity INT NOT NULL DEFAULT 1,
  demo_topic VARCHAR(200),
  instructions TEXT,
  remarks TEXT,
  demo_status VARCHAR(30) NOT NULL DEFAULT 'Scheduled',
  attendance_status VARCHAR(30) NOT NULL DEFAULT 'Pending',
  attendance_marked_at TIMESTAMPTZ,
  attendance_marked_by VARCHAR(120),
  interest_level VARCHAR(20) NOT NULL DEFAULT 'Warm',
  knowledge_level VARCHAR(30) DEFAULT 'Beginner',
  trainer_feedback TEXT,
  recommended_course VARCHAR(150),
  next_follow_up_date DATE,
  batch_transfer_request BOOLEAN NOT NULL DEFAULT FALSE,
  batch_transfer_notes TEXT,
  reschedule_requested BOOLEAN NOT NULL DEFAULT FALSE,
  reschedule_requested_date DATE,
  reschedule_requested_time VARCHAR(40),
  reschedule_reason TEXT,
  reschedule_requested_at TIMESTAMPTZ,
  admission_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
  cancellation_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  feedback_submitted_at TIMESTAMPTZ,
  feedback_by_user_id INT,
  feedback_by_name VARCHAR(120),
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS demo_code VARCHAR(40);
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS start_time VARCHAR(10) NOT NULL DEFAULT '11:00';
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS end_time VARCHAR(10) NOT NULL DEFAULT '12:00';
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS duration_minutes INT NOT NULL DEFAULT 60;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS session_type VARCHAR(20) NOT NULL DEFAULT 'Individual';
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS classroom VARCHAR(100);
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS branch VARCHAR(100);
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS capacity INT NOT NULL DEFAULT 1;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS demo_topic VARCHAR(200);
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS instructions TEXT;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS remarks TEXT;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS attendance_status VARCHAR(30) NOT NULL DEFAULT 'Pending';
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS attendance_marked_at TIMESTAMPTZ;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS attendance_marked_by VARCHAR(120);
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS knowledge_level VARCHAR(30) DEFAULT 'Beginner';
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS reschedule_requested BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS reschedule_requested_date DATE;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS reschedule_requested_time VARCHAR(40);
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS reschedule_reason TEXT;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS reschedule_requested_at TIMESTAMPTZ;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE demo_classes ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

UPDATE demo_classes
SET demo_code = CONCAT('DEMO-', EXTRACT(YEAR FROM COALESCE(created_at, NOW()))::int, '-', LPAD(id::text, 4, '0'))
WHERE demo_code IS NULL OR demo_code = '';

CREATE TABLE IF NOT EXISTS demo_activity_logs (
  id BIGSERIAL PRIMARY KEY,
  demo_id INT NOT NULL REFERENCES demo_classes(id) ON DELETE CASCADE,
  action_type VARCHAR(50) NOT NULL,
  actor_name VARCHAR(120),
  actor_role VARCHAR(40),
  details TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_demo_classes_trainer
  ON demo_classes(trainer_id, demo_date DESC);

CREATE INDEX IF NOT EXISTS idx_demo_classes_lead
  ON demo_classes(lead_id);

CREATE INDEX IF NOT EXISTS idx_demo_classes_counsellor
  ON demo_classes(assigned_counsellor);

CREATE INDEX IF NOT EXISTS idx_demo_activity_logs_demo
  ON demo_activity_logs(demo_id, created_at DESC);

CREATE TABLE IF NOT EXISTS demo_sessions (
  id SERIAL PRIMARY KEY,
  lead_id INT REFERENCES leads(id) ON DELETE SET NULL,
  lead_name VARCHAR(150) NOT NULL,
  lead_phone VARCHAR(30) DEFAULT '',
  lead_email VARCHAR(150) DEFAULT '',
  interested_course VARCHAR(150) NOT NULL DEFAULT '',
  assigned_counsellor VARCHAR(120) NOT NULL DEFAULT 'Admissions Desk',
  trainer_id INT REFERENCES trainers(id) ON DELETE SET NULL,
  demo_date DATE NOT NULL,
  time_slot VARCHAR(80) NOT NULL DEFAULT '11:00 AM - 12:00 PM',
  demo_mode VARCHAR(30) NOT NULL DEFAULT 'Online',
  location_or_link VARCHAR(255) DEFAULT '',
  interest_level VARCHAR(20) NOT NULL DEFAULT 'Warm',
  status VARCHAR(30) NOT NULL DEFAULT 'Scheduled',
  reschedule_note TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_demo_sessions_trainer_date
  ON demo_sessions(trainer_id, demo_date ASC, id DESC);

CREATE INDEX IF NOT EXISTS idx_demo_sessions_lead_id
  ON demo_sessions(lead_id);
`;

export const DEMO_SESSION_SELECT_SQL = `
SELECT
  d.id,
  d.lead_id,
  d.lead_name,
  d.lead_phone,
  d.lead_email,
  d.interested_course,
  d.assigned_counsellor,
  d.trainer_id,
  TO_CHAR(d.demo_date, 'YYYY-MM-DD') AS demo_date,
  d.time_slot,
  d.demo_mode,
  d.location_or_link,
  d.interest_level,
  d.status,
  d.reschedule_note,
  d.notes,
  d.created_by,
  d.created_at,
  d.updated_at,
  t.name AS trainer_name,
  t.email AS trainer_email,
  l.full_name AS joined_lead_name,
  l.phone AS joined_lead_phone,
  l.email AS joined_lead_email,
  l.interested_course AS joined_interested_course,
  l.assigned_counsellor AS joined_assigned_counsellor,
  l.priority AS joined_interest_level
FROM demo_sessions d
LEFT JOIN trainers t ON d.trainer_id = t.id
LEFT JOIN leads l ON d.lead_id = l.id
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
            GRANT SELECT, INSERT, UPDATE, DELETE ON demo_classes, demo_activity_logs, demo_sessions TO crm_app_user;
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
        await pool.query('SELECT 1 FROM demo_activity_logs LIMIT 1');
        await pool.query('SELECT 1 FROM demo_sessions LIMIT 1');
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

export async function resolveEffectiveTrainerId(user) {
  if (!user || user.role !== 'trainer') return null;

  if (user.trainer_id != null && Number.isInteger(Number(user.trainer_id)) && Number(user.trainer_id) > 0) {
    return Number(user.trainer_id);
  }

  const email = String(user.email || '').trim().toLowerCase();
  const name = String(user.name || '').trim().toLowerCase();

  try {
    if (email) {
      const byEmail = await pool.query(
        'SELECT id FROM trainers WHERE LOWER(TRIM(email)) = $1 LIMIT 1',
        [email]
      );
      if (byEmail.rows[0]?.id) return Number(byEmail.rows[0].id);
    }

    if (name) {
      const byName = await pool.query(
        'SELECT id FROM trainers WHERE LOWER(TRIM(name)) = $1 LIMIT 1',
        [name]
      );
      if (byName.rows[0]?.id) return Number(byName.rows[0].id);
    }
  } catch (err) {
    console.warn('resolveEffectiveTrainerId warning:', err.message);
  }

  return null;
}

export function formatDemoSessionRow(row) {
  if (!row) return null;
  const demoDate =
    typeof row.demo_date === 'string'
      ? row.demo_date.slice(0, 10)
      : row.demo_date instanceof Date && !isNaN(row.demo_date.getTime())
        ? row.demo_date.toISOString().slice(0, 10)
        : '';

  return {
    id: row.id,
    leadId: row.lead_id || null,
    leadName: row.lead_name || row.joined_lead_name || 'Prospective Student',
    leadPhone: row.lead_phone || row.joined_lead_phone || '',
    leadEmail: row.lead_email || row.joined_lead_email || '',
    interestedCourse: row.interested_course || row.joined_interested_course || 'General Program',
    assignedCounsellor: row.assigned_counsellor || row.joined_assigned_counsellor || 'Admissions Desk',
    trainerId: row.trainer_id || null,
    trainerName: row.trainer_name || 'Assigned Trainer',
    demoDate,
    timeSlot: row.time_slot || '11:00 AM - 12:00 PM',
    demoMode: row.demo_mode || 'Online',
    locationOrLink: row.location_or_link || (row.demo_mode === 'Offline' ? 'Campus Counseling Room' : 'Online'),
    interestLevel: row.interest_level || row.joined_interest_level || 'Warm',
    status: row.status || 'Scheduled',
    rescheduleNote: row.reschedule_note || '',
    notes: row.notes || '',
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

import { pool } from '../db.js';

let timelineSchemaEnsured = false;
let ensurePromise = null;

export const TIMELINE_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS lead_timeline_profiles (
  lead_id INT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
  lead_name VARCHAR(120),
  urgency VARCHAR(40) NOT NULL DEFAULT 'Medium',
  category VARCHAR(80) NOT NULL DEFAULT 'Course Inquiry',
  communication_channel VARCHAR(50) NOT NULL DEFAULT 'WhatsApp',
  last_subject VARCHAR(255),
  last_message TEXT,
  mail_sender_key VARCHAR(80),
  mail_from_name VARCHAR(120),
  mail_from_email VARCHAR(150),
  mail_to_name VARCHAR(120),
  mail_to_email VARCHAR(150),
  mail_template_id VARCHAR(40) DEFAULT 'demo',
  updated_by VARCHAR(100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lead_timeline_messages (
  id SERIAL PRIMARY KEY,
  lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  direction VARCHAR(20) NOT NULL DEFAULT 'sent',
  channel VARCHAR(50) NOT NULL DEFAULT 'WhatsApp',
  subject VARCHAR(255),
  message TEXT NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Course Inquiry',
  urgency VARCHAR(40) NOT NULL DEFAULT 'Medium',
  sender_name VARCHAR(120),
  sender_email VARCHAR(150),
  recipient_name VARCHAR(120),
  recipient_email VARCHAR(150),
  template_id VARCHAR(40),
  email_delivered BOOLEAN NOT NULL DEFAULT FALSE,
  delivery_provider VARCHAR(40),
  delivery_message_id VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lead_timeline_messages_lead_id
  ON lead_timeline_messages(lead_id, created_at DESC, id DESC);
`;

export async function ensureTimelineTables() {
  if (timelineSchemaEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await pool.query(TIMELINE_TABLES_SQL);
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON lead_timeline_profiles, lead_timeline_messages TO crm_app_user;
            GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
          END IF;
        END
        $$;
      `).catch(() => null);
      timelineSchemaEnsured = true;
      return true;
    } catch (err) {
      // Check if tables already exist (e.g., running as crm_app_user without DDL privileges)
      try {
        await pool.query('SELECT 1 FROM lead_timeline_profiles LIMIT 1');
        await pool.query('SELECT 1 FROM lead_timeline_messages LIMIT 1');
        timelineSchemaEnsured = true;
        return true;
      } catch {
        console.warn('Timeline tables check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

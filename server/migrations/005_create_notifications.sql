-- 005_create_notifications.sql
-- Create notifications table for the CRM

BEGIN;

CREATE TABLE IF NOT EXISTS notifications (
    id            BIGSERIAL PRIMARY KEY,
    type          TEXT NOT NULL,               -- e.g. 'lead', 'admission', 'payment', 'overdue'
    title         TEXT NOT NULL,
    description   TEXT,
    category      TEXT,                        -- e.g. 'Leads & Admissions', 'Fees & Payment'
    related_id    BIGINT,                      -- id of lead/admission/student/fee etc.
    entity_type   TEXT,                        -- 'lead' | 'admission' | 'student' | 'fee'
    event_key     TEXT,                        -- deduplication key for events & once-per-day due checks
    metadata      JSONB DEFAULT '{}'::jsonb,   -- extra identifiers for navigation
    created_at    TIMESTAMP WITH TIME ZONE DEFAULT now(),
    read_at       TIMESTAMP WITH TIME ZONE,    -- NULL = unread
    deleted       BOOLEAN DEFAULT FALSE
);

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS entity_type TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_key TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications (read_at) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_type ON notifications (type);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_event_key_unique ON notifications (event_key) WHERE event_key IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
    GRANT SELECT, INSERT, UPDATE ON notifications TO crm_app_user;
    GRANT USAGE, SELECT ON SEQUENCE notifications_id_seq TO crm_app_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_backup_user') THEN
    GRANT SELECT ON notifications TO crm_backup_user;
    GRANT SELECT ON SEQUENCE notifications_id_seq TO crm_backup_user;
  END IF;
END
$$;

COMMIT;

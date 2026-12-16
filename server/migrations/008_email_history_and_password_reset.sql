-- Migration 008: Email History Log & Secure Password Reset Tokens
-- Stores Brevo email delivery history and single-use expiring password reset tokens.

BEGIN;

CREATE TABLE IF NOT EXISTS email_history (
  id BIGSERIAL PRIMARY KEY,
  email_type VARCHAR(50) NOT NULL DEFAULT 'transactional',
  recipient_email VARCHAR(150) NOT NULL,
  recipient_name VARCHAR(150),
  subject VARCHAR(255) NOT NULL,
  status VARCHAR(30) NOT NULL, -- 'sent' | 'failed' | 'skipped'
  provider VARCHAR(40) NOT NULL DEFAULT 'brevo',
  message_id VARCHAR(255),
  error_details TEXT,
  related_entity_type VARCHAR(50),
  related_entity_id VARCHAR(80),
  event_key VARCHAR(180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE email_history ADD COLUMN IF NOT EXISTS event_key VARCHAR(180);

CREATE INDEX IF NOT EXISTS idx_email_history_recipient_created
  ON email_history(recipient_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_history_created_at
  ON email_history(created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_email_history_event_key
  ON email_history(event_key)
  WHERE event_key IS NOT NULL;

ALTER TABLE leads ADD COLUMN IF NOT EXISTS priority_updated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id INT NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  requested_ip INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
  ON password_reset_tokens(user_id, expires_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
    GRANT SELECT, INSERT ON email_history TO crm_app_user;
    GRANT SELECT, INSERT, UPDATE ON password_reset_tokens TO crm_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
  END IF;
END
$$;

COMMIT;

-- Migration 006: Superadmin Social Media Integrations (WhatsApp, Facebook, Instagram)
-- Stores encrypted platform credentials, webhook verification settings, lead routing rules,
-- and recent webhook / test activity logs.

BEGIN;

CREATE TABLE IF NOT EXISTS social_integrations (
  id SERIAL PRIMARY KEY,
  platform VARCHAR(30) UNIQUE NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  account_name VARCHAR(160),
  account_id VARCHAR(120),
  business_id VARCHAR(120),
  phone_or_handle VARCHAR(120),
  access_token_enc TEXT,
  webhook_verify_token_enc TEXT,
  app_secret_enc TEXT,
  auto_create_lead BOOLEAN NOT NULL DEFAULT TRUE,
  default_course VARCHAR(150),
  default_assignee VARCHAR(120) NOT NULL DEFAULT 'Admissions Desk',
  default_priority VARCHAR(20) NOT NULL DEFAULT 'Warm',
  sync_messages_to_timeline BOOLEAN NOT NULL DEFAULT TRUE,
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  connection_status VARCHAR(40) NOT NULL DEFAULT 'Not Configured',
  last_tested_at TIMESTAMPTZ,
  last_webhook_at TIMESTAMPTZ,
  last_error TEXT,
  updated_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS social_integration_logs (
  id SERIAL PRIMARY KEY,
  platform VARCHAR(30) NOT NULL,
  event_type VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'success',
  summary TEXT NOT NULL,
  lead_id INT REFERENCES leads(id) ON DELETE SET NULL,
  payload_preview JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_social_integration_logs_platform_created
  ON social_integration_logs(platform, created_at DESC, id DESC);

INSERT INTO social_integrations (platform, display_name, settings_json)
VALUES
  ('whatsapp', 'WhatsApp Business Cloud API', '{"autoReplyGreeting": false, "captureInboundMessages": true, "templateSync": true}'::jsonb),
  ('facebook', 'Facebook Lead Ads & Messenger', '{"leadAdsInstantSync": true, "messengerInboxSync": true, "pageFormMapping": true}'::jsonb),
  ('instagram', 'Instagram Business & Lead DM', '{"dmAutoLeadCapture": true, "storyMentionAlerts": false, "commentToLead": false}'::jsonb)
ON CONFLICT (platform) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON social_integrations, social_integration_logs TO crm_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
  END IF;
END
$$;

COMMIT;

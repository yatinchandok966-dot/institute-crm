import crypto from 'node:crypto';
import { pool } from '../db.js';
import { encryptSecret } from './crypto.js';

let socialSchemaEnsured = false;
let ensurePromise = null;

export const SUPPORTED_SOCIAL_PLATFORMS = ['whatsapp', 'facebook', 'instagram'];

export const SOCIAL_TABLES_SQL = `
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
`;

const DEFAULT_PLATFORMS = [
  {
    platform: 'whatsapp',
    displayName: 'WhatsApp Business Cloud API',
    settings: { autoReplyGreeting: false, captureInboundMessages: true, templateSync: true },
  },
  {
    platform: 'facebook',
    displayName: 'Facebook Lead Ads & Messenger',
    settings: { leadAdsInstantSync: true, messengerInboxSync: true, pageFormMapping: true },
  },
  {
    platform: 'instagram',
    displayName: 'Instagram Business & Lead DM',
    settings: { dmAutoLeadCapture: true, storyMentionAlerts: false, commentToLead: false },
  },
];

export async function ensureSocialTables() {
  if (socialSchemaEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await pool.query(SOCIAL_TABLES_SQL);
      for (const item of DEFAULT_PLATFORMS) {
        const defaultVerifyToken = encryptSecret(`edupulse_${item.platform}_${crypto.randomBytes(12).toString('hex')}`);
        await pool.query(
          `INSERT INTO social_integrations (platform, display_name, webhook_verify_token_enc, settings_json)
           VALUES ($1, $2, $3, $4::jsonb)
           ON CONFLICT (platform) DO NOTHING`,
          [item.platform, item.displayName, defaultVerifyToken, JSON.stringify(item.settings)]
        );
      }
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON social_integrations, social_integration_logs TO crm_app_user;
            GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
          END IF;
        END
        $$;
      `).catch(() => null);
      socialSchemaEnsured = true;
      return true;
    } catch (err) {
      try {
        await pool.query('SELECT 1 FROM social_integrations LIMIT 1');
        await pool.query('SELECT 1 FROM social_integration_logs LIMIT 1');
        socialSchemaEnsured = true;
        return true;
      } catch {
        console.warn('Social integrations tables check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

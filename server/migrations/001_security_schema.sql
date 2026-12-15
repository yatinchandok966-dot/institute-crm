-- Migration 001: Security Schema (Auth, MFA, Sessions, Audit Logs, Rate Limiting, Immutability Triggers)
-- Run as DATABASE_URL_ADMIN (neondb_owner) only.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Staff user accounts
CREATE TABLE IF NOT EXISTS crm_users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(150) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(30) NOT NULL CHECK (role IN ('director', 'counselor', 'trainer')),
  trainer_id INT REFERENCES trainers(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret_enc TEXT,
  last_totp_step BIGINT,
  failed_login_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Server-side sessions with sliding + absolute expiry and CSRF nonce binding
CREATE TABLE IF NOT EXISTS crm_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id INT NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  csrf_nonce TEXT NOT NULL,
  ip_address INET,
  user_agent TEXT,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_sessions_user_id ON crm_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_crm_sessions_expires_at ON crm_sessions(expires_at);

-- 3. Short-lived MFA challenges (two-phase login)
CREATE TABLE IF NOT EXISTS mfa_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id INT NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  challenge_token_hash TEXT UNIQUE NOT NULL,
  purpose VARCHAR(30) NOT NULL CHECK (purpose IN ('verify', 'enroll')),
  pending_secret_enc TEXT,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. One-time hashed MFA recovery codes
CREATE TABLE IF NOT EXISTS crm_user_recovery_codes (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recovery_codes_user_id ON crm_user_recovery_codes(user_id);

-- 5. Append-only audit logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id INT REFERENCES crm_users(id) ON DELETE SET NULL,
  actor_email VARCHAR(150),
  actor_role VARCHAR(30),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(80),
  changes JSONB,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

-- 6. Append-only security events
CREATE TABLE IF NOT EXISTS security_events (
  id BIGSERIAL PRIMARY KEY,
  event_type VARCHAR(80) NOT NULL,
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  actor_user_id INT REFERENCES crm_users(id) ON DELETE SET NULL,
  ip_address INET,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_events_type_time ON security_events(event_type, created_at DESC);

-- 7. Distributed PostgreSQL rate-limit buckets
CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  hits INT NOT NULL DEFAULT 1,
  window_expires_at TIMESTAMPTZ NOT NULL
);

-- 8. Immutability trigger for audit_logs and security_events
CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit and security event logs are append-only'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

DROP TRIGGER IF EXISTS trg_security_events_immutable ON security_events;
CREATE TRIGGER trg_security_events_immutable
  BEFORE UPDATE OR DELETE ON security_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

-- 9. Immutability trigger for financial payment records
CREATE OR REPLACE FUNCTION prevent_fee_payment_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Financial payment records are immutable; insert a REVERSAL entry instead'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_fee_payments_immutable ON fee_payments;
CREATE TRIGGER trg_fee_payments_immutable
  BEFORE UPDATE OR DELETE ON fee_payments
  FOR EACH ROW EXECUTE FUNCTION prevent_fee_payment_mutation();

-- 10. Prevent users from escalating their own role or reactivating themselves
CREATE OR REPLACE FUNCTION prevent_self_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user = 'crm_app_user'
     AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
     AND NEW.id = current_setting('app.user_id', true)::int THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Users cannot modify their own role or active status'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_users_no_self_escalation ON crm_users;
CREATE TRIGGER trg_crm_users_no_self_escalation
  BEFORE UPDATE ON crm_users
  FOR EACH ROW EXECUTE FUNCTION prevent_self_privilege_escalation();

-- 11. Pre-auth narrow lookup function (SECURITY DEFINER bypasses RLS for login only)
CREATE OR REPLACE FUNCTION auth_get_user_by_email(p_email TEXT)
RETURNS TABLE (
  id INT,
  email VARCHAR,
  name VARCHAR,
  password_hash TEXT,
  role VARCHAR,
  is_active BOOLEAN,
  mfa_enabled BOOLEAN,
  mfa_secret_enc TEXT,
  last_totp_step BIGINT,
  failed_login_attempts INT,
  locked_until TIMESTAMPTZ,
  trainer_id INT
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT id, email, name, password_hash, role, is_active, mfa_enabled,
         mfa_secret_enc, last_totp_step, failed_login_attempts, locked_until, trainer_id
  FROM crm_users
  WHERE LOWER(TRIM(email)) = LOWER(TRIM(p_email))
  LIMIT 1;
$$;

COMMIT;

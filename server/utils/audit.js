import { pool } from '../db.js';

const SENSITIVE_KEY_RE = /password|secret|token|cookie|authorization|csrf|mfa_secret|recovery|hash/i;

/**
 * Recursively strips sensitive keys before storing objects in audit or security logs.
 */
export function redactSensitive(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (typeof value !== 'object') return value;

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSensitive(v);
    }
  }
  return out;
}

/**
 * Records an append-only business audit log entry.
 */
export async function recordAudit(dbClient, { actor, action, entityType, entityId = null, changes = null, req = null }) {
  const runner = dbClient || pool;
  const ip = req?.ip || null;
  const ua = req?.get?.('user-agent') || null;
  const safeChanges = changes ? redactSensitive(changes) : null;

  await runner.query(
    `INSERT INTO audit_logs
       (actor_user_id, actor_email, actor_role, action, entity_type, entity_id, changes, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::inet, $9)`,
    [
      actor?.id ?? null,
      actor?.email ?? null,
      actor?.role ?? null,
      action,
      entityType,
      entityId != null ? String(entityId) : null,
      safeChanges ? JSON.stringify(safeChanges) : null,
      ip,
      ua ? String(ua).slice(0, 500) : null,
    ]
  );
}

/**
 * Records a security event (non-throwing so auth/error paths stay resilient).
 */
export async function recordSecurityEvent(dbClient, { eventType, severity = 'medium', actorUserId = null, req = null, details = null }) {
  const runner = dbClient || pool;
  const ip = req?.ip || null;
  const safeDetails = details ? redactSensitive(details) : null;

  try {
    await runner.query(
      `INSERT INTO security_events (event_type, severity, actor_user_id, ip_address, details)
       VALUES ($1, $2, $3, $4::inet, $5::jsonb)`,
      [
        eventType,
        severity,
        actorUserId ?? null,
        ip,
        safeDetails ? JSON.stringify(safeDetails) : null,
      ]
    );
  } catch (err) {
    console.error('Security event log error:', err.message);
  }
}

import { pool, withDbContext } from '../db.js';
import { sha256Hex, verifyCsrfToken } from '../utils/crypto.js';

export const IDLE_TIMEOUT_MS = 8 * 60 * 60 * 1000;      // 8 hours
export const ABSOLUTE_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24 hours
export const ACTIVITY_THROTTLE_MS = 60 * 1000;          // 60 seconds

export const SESSION_COOKIE_NAME = 'crm_sid';
export const MFA_COOKIE_NAME = 'crm_mfa';

/**
 * Validates the HttpOnly session cookie, enforces idle (8h) and absolute (24h)
 * expiry, checks user active status via RLS-scoped query, and throttles activity updates.
 */
export async function requireAuth(req, res, next) {
  try {
    const rawSid = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawSid) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const tokenHash = sha256Hex(rawSid);
    const sessionRes = await pool.query(
      `SELECT id, user_id, csrf_nonce, last_activity_at, expires_at, absolute_expires_at, revoked_at
       FROM crm_sessions
       WHERE token_hash = $1
       LIMIT 1`,
      [tokenHash]
    );

    if (sessionRes.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const session = sessionRes.rows[0];
    const now = Date.now();

    if (session.revoked_at) {
      return res.status(401).json({ error: 'Session has been revoked' });
    }
    if (now > new Date(session.absolute_expires_at).getTime()) {
      return res.status(401).json({ error: 'Session expired (absolute limit)' });
    }
    if (now > new Date(session.expires_at).getTime()) {
      return res.status(401).json({ error: 'Session expired' });
    }
    const lastActivityMs = new Date(session.last_activity_at).getTime();
    if (now - lastActivityMs > IDLE_TIMEOUT_MS) {
      return res.status(401).json({ error: 'Session expired due to inactivity' });
    }

    // Load user inside RLS context (app.user_id = session.user_id)
    const user = await withDbContext({ id: session.user_id, role: '', trainer_id: null }, async (client) => {
      try {
        const userRes = await client.query(
          `SELECT id, email, name, role, trainer_id, student_id, is_active, mfa_enabled, created_at
           FROM crm_users
           WHERE id = $1
           LIMIT 1`,
          [session.user_id]
        );
        return userRes.rows[0] || null;
      } catch (colErr) {
        if (colErr?.code === '42703') {
          const fallbackRes = await client.query(
            `SELECT id, email, name, role, trainer_id, is_active, mfa_enabled, created_at
             FROM crm_users
             WHERE id = $1
             LIMIT 1`,
            [session.user_id]
          );
          return fallbackRes.rows[0] || null;
        }
        throw colErr;
      }
    });

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Account is inactive or unavailable' });
    }

    // Throttle sliding activity updates to at most once every 60 seconds
    if (now - lastActivityMs >= ACTIVITY_THROTTLE_MS) {
      await pool.query(
        `UPDATE crm_sessions
         SET last_activity_at = NOW(),
             expires_at = LEAST(NOW() + INTERVAL '8 hours', absolute_expires_at)
         WHERE id = $1`,
        [session.id]
      );
    }

    req.user = user;
    req.session = session;
    return next();
  } catch (err) {
    console.error('Auth middleware error:', err.message);
    return res.status(500).json({ error: 'Authentication verification failed' });
  }
}

/**
 * Enforces role-based access control on authenticated routes.
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    return next();
  };
}

/**
 * Enforces CSRF token validation bound to the current session on state-changing requests.
 */
export function requireCsrf(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  if (!req.session) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const headerToken = req.get('x-csrf-token');
  if (!verifyCsrfToken(headerToken, req.session.id, req.session.csrf_nonce)) {
    return res.status(403).json({ error: 'Invalid or missing CSRF token' });
  }

  return next();
}

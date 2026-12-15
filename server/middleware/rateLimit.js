import { pool } from '../db.js';
import { recordSecurityEvent } from '../utils/audit.js';

/**
 * Computes progressive lockout duration (capped at 15 minutes to prevent permanent DoS).
 */
export function getProgressiveLockoutMs(failedAttempts) {
  if (failedAttempts < 5) return 0;
  if (failedAttempts < 8) return 60 * 1000;        // 1 minute
  if (failedAttempts < 11) return 5 * 60 * 1000;   // 5 minutes
  return 15 * 60 * 1000;                           // 15 minutes cap
}

/**
 * Extracts client IP respecting Express `trust proxy` configuration.
 */
export function extractClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

/**
 * PostgreSQL-backed distributed rate limiter.
 * Fails closed (503) for sensitive auth/public endpoints if the DB store fails.
 */
export function createRateLimiter({ keyPrefix, windowMs, maxHits, failClosed = true, keyGenerator = null }) {
  return async (req, res, next) => {
    const identity = keyGenerator ? keyGenerator(req) : extractClientIp(req);
    const bucketKey = `${keyPrefix}:${identity}`;

    try {
      const result = await pool.query(
        `INSERT INTO rate_limit_buckets (bucket_key, hits, window_expires_at)
         VALUES ($1, 1, NOW() + ($2::bigint * INTERVAL '1 millisecond'))
         ON CONFLICT (bucket_key) DO UPDATE
           SET hits = CASE
                 WHEN rate_limit_buckets.window_expires_at <= NOW() THEN 1
                 ELSE rate_limit_buckets.hits + 1
               END,
               window_expires_at = CASE
                 WHEN rate_limit_buckets.window_expires_at <= NOW()
                   THEN NOW() + ($2::bigint * INTERVAL '1 millisecond')
                 ELSE rate_limit_buckets.window_expires_at
               END
         RETURNING hits, window_expires_at`,
        [bucketKey, windowMs]
      );

      const { hits, window_expires_at: windowExpiresAt } = result.rows[0];
      if (hits > maxHits) {
        const retryAfterSec = Math.max(1, Math.ceil((new Date(windowExpiresAt).getTime() - Date.now()) / 1000));
        res.set('Retry-After', String(retryAfterSec));
        await recordSecurityEvent(pool, {
          eventType: 'rate_limit_exceeded',
          severity: 'medium',
          actorUserId: req.user?.id ?? null,
          req,
          details: { keyPrefix, hits, maxHits },
        });
        return res.status(429).json({ error: 'Too many requests. Please try again later.' });
      }

      return next();
    } catch (err) {
      console.error(`Rate limiter error (${keyPrefix}):`, err.message);
      await recordSecurityEvent(pool, {
        eventType: 'rate_limiter_db_failure',
        severity: 'high',
        actorUserId: req.user?.id ?? null,
        req,
        details: { keyPrefix, error: err.message },
      });

      if (failClosed) {
        return res.status(503).json({ error: 'Service temporarily unavailable. Please try again shortly.' });
      }
      return next();
    }
  };
}

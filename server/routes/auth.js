import express from 'express';
import { z } from 'zod';
import { pool, withDbContext } from '../db.js';
import {
  ABSOLUTE_TIMEOUT_MS,
  MFA_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  requireAuth,
  requireCsrf,
  requireRole,
} from '../middleware/auth.js';
import { createRateLimiter, getProgressiveLockoutMs } from '../middleware/rateLimit.js';
import { intIdParamSchema, validateBody, validateParams } from '../middleware/validate.js';
import { recordAudit, recordSecurityEvent } from '../utils/audit.js';
import { ensureEmailTables } from '../utils/emailTables.js';
import { sendPasswordResetEmail, sendPasswordChangedEmail } from '../services/emailService.js';
import { activateStudentAccount, validateActivationToken } from '../services/studentAccountService.js';
import {
  buildOtpAuthUri,
  computeCsrfToken,
  decryptSecret,
  encryptSecret,
  generateRandomToken,
  generateRecoveryCodes,
  generateTotpSecret,
  hashPassword,
  hashRecoveryCode,
  sha256Hex,
  verifyPassword,
  verifyTotpCode,
} from '../utils/crypto.js';

const authRouter = express.Router();
const adminRouter = express.Router();

const MFA_CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minutes

function isSecureRequest(req) {
  if (!req) return process.env.NODE_ENV === 'production';
  const proto = String(req.get?.('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  return Boolean(req.secure || proto === 'https');
}

function getCookieOptions(maxAgeMs, req = null) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: maxAgeMs,
  };
}

function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    trainer_id: user.trainer_id ?? null,
    student_id: user.student_id ?? null,
    is_active: user.is_active,
    mfa_enabled: user.mfa_enabled,
  };
}

async function createSessionForUser(res, user, req, keepSignedIn = true) {
  const rawSid = generateRandomToken(32);
  const tokenHash = sha256Hex(rawSid);
  const csrfNonce = generateRandomToken(24);
  const ip = req.ip || null;
  const ua = req.get('user-agent') || null;
  const sessionDaysMs = keepSignedIn ? 7 * 24 * 60 * 60 * 1000 : ABSOLUTE_TIMEOUT_MS;
  const absoluteInterval = keepSignedIn ? '7 days' : '24 hours';

  const ins = await pool.query(
    `INSERT INTO crm_sessions
       (user_id, token_hash, csrf_nonce, ip_address, user_agent, last_activity_at, expires_at, absolute_expires_at)
     VALUES
       ($1, $2, $3, $4::inet, $5, NOW(), NOW() + INTERVAL '8 hours', NOW() + ($6)::interval)
     RETURNING id`,
    [user.id, tokenHash, csrfNonce, ip, ua ? String(ua).slice(0, 500) : null, absoluteInterval]
  );

  const sessionId = ins.rows[0].id;
  res.cookie(SESSION_COOKIE_NAME, rawSid, getCookieOptions(sessionDaysMs, req));
  return {
    sessionId,
    csrfToken: computeCsrfToken(sessionId, csrfNonce),
  };
}

const loginLimiterIp = createRateLimiter({
  keyPrefix: 'auth_login_ip',
  windowMs: 5 * 60 * 1000,
  maxHits: 25,
  failClosed: true,
});

const mfaLimiter = createRateLimiter({
  keyPrefix: 'auth_mfa_ip',
  windowMs: 5 * 60 * 1000,
  maxHits: 20,
  failClosed: true,
});

const loginSchema = z.object({
  email: z.string().trim().email().max(150),
  password: z.string().min(1).max(200),
  keepSignedIn: z.boolean().optional().default(true),
});

const mfaCodeSchema = z.object({
  code: z.string().trim().min(6).max(32),
});

authRouter.post('/login', loginLimiterIp, validateBody(loginSchema), async (req, res) => {
  const { email, password, keepSignedIn } = req.validatedBody;
  const normalizedEmail = email.toLowerCase();

  try {
    // Narrow SECURITY DEFINER lookup bypasses RLS safely before authentication
    const userRes = await pool.query('SELECT * FROM auth_get_user_by_email($1)', [normalizedEmail]);
    const user = userRes.rows[0];

    if (!user) {
      await recordSecurityEvent(pool, {
        eventType: 'login_failed_unknown_email',
        severity: 'low',
        req,
        details: { email: normalizedEmail },
      });
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      const retryAfterSec = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 1000));
      res.set('Retry-After', String(retryAfterSec));
      await recordSecurityEvent(pool, {
        eventType: 'login_blocked_lockout',
        severity: 'medium',
        actorUserId: user.id,
        req,
        details: { retryAfterSec },
      });
      return res.status(429).json({
        error: `Too many failed attempts. Please wait ${retryAfterSec} seconds before retrying.`,
      });
    }

    const validPassword = await verifyPassword(user.password_hash, password);
    if (!validPassword) {
      const nextAttempts = (user.failed_login_attempts || 0) + 1;
      const lockoutMs = getProgressiveLockoutMs(nextAttempts);

      await withDbContext({ id: user.id, role: '', trainer_id: null }, async (client) => {
        await client.query(
          `UPDATE crm_users
           SET failed_login_attempts = $1,
               locked_until = CASE WHEN $2::bigint > 0 THEN NOW() + ($2::bigint * INTERVAL '1 millisecond') ELSE NULL END,
               updated_at = NOW()
           WHERE id = $3`,
          [nextAttempts, lockoutMs, user.id]
        );
      });

      await recordSecurityEvent(pool, {
        eventType: 'login_failed_bad_password',
        severity: nextAttempts >= 5 ? 'high' : 'low',
        actorUserId: user.id,
        req,
        details: { failedAttempts: nextAttempts, lockoutMs },
      });

      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (!user.is_active) {
      await recordSecurityEvent(pool, {
        eventType: 'login_blocked_inactive_user',
        severity: 'medium',
        actorUserId: user.id,
        req,
      });
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Reset failed login counter
    if (user.failed_login_attempts > 0 || user.locked_until) {
      await withDbContext({ id: user.id, role: '', trainer_id: null }, async (client) => {
        await client.query(
          `UPDATE crm_users
           SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
           WHERE id = $1`,
          [user.id]
        );
      });
    }

    // Two-phase MFA: never create an authenticated session before MFA succeeds
    if (user.mfa_enabled) {
      const rawChallenge = generateRandomToken(32);
      await pool.query(
        `INSERT INTO mfa_challenges (user_id, challenge_token_hash, purpose, expires_at)
         VALUES ($1, $2, 'verify', NOW() + INTERVAL '10 minutes')`,
        [user.id, sha256Hex(rawChallenge)]
      );
      res.cookie(MFA_COOKIE_NAME, rawChallenge, getCookieOptions(MFA_CHALLENGE_TTL_MS, req));
      return res.json({ mfaRequired: true, purpose: 'verify' });
    }

    if (user.role === 'director' && process.env.REQUIRE_DIRECTOR_MFA === 'true') {
      const secret = generateTotpSecret();
      const pendingEnc = encryptSecret(secret);
      const rawChallenge = generateRandomToken(32);
      await pool.query(
        `INSERT INTO mfa_challenges (user_id, challenge_token_hash, purpose, pending_secret_enc, expires_at)
         VALUES ($1, $2, 'enroll', $3, NOW() + INTERVAL '10 minutes')`,
        [user.id, sha256Hex(rawChallenge), pendingEnc]
      );
      res.cookie(MFA_COOKIE_NAME, rawChallenge, getCookieOptions(MFA_CHALLENGE_TTL_MS, req));
      return res.json({
        mfaRequired: true,
        purpose: 'enroll',
        otpauthUrl: buildOtpAuthUri({ email: user.email, secret }),
        manualSecret: secret,
      });
    }

    const { csrfToken } = await createSessionForUser(res, user, req, keepSignedIn);
    await recordAudit(pool, {
      actor: user,
      action: 'auth_login',
      entityType: 'crm_users',
      entityId: user.id,
      req,
    });
    return res.json({ mfaRequired: false, user: sanitizeUser(user), csrfToken });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ error: 'Authentication failed' });
  }
});

async function loadPendingChallenge(req, expectedPurpose) {
  const rawChallenge = req.cookies?.[MFA_COOKIE_NAME];
  if (!rawChallenge) return { error: 'MFA challenge required', status: 401 };

  const challengeRes = await pool.query(
    `SELECT id, user_id, purpose, pending_secret_enc, attempts, expires_at, consumed_at
     FROM mfa_challenges
     WHERE challenge_token_hash = $1
     LIMIT 1`,
    [sha256Hex(rawChallenge)]
  );

  const challenge = challengeRes.rows[0];
  if (!challenge || challenge.purpose !== expectedPurpose) {
    return { error: 'Invalid MFA challenge', status: 401 };
  }
  if (challenge.consumed_at) {
    return { error: 'MFA challenge already used', status: 401 };
  }
  if (Date.now() > new Date(challenge.expires_at).getTime()) {
    return { error: 'MFA challenge expired', status: 401 };
  }
  if (challenge.attempts >= 5) {
    return { error: 'MFA challenge attempt limit exceeded', status: 401 };
  }

  const user = await withDbContext({ id: challenge.user_id, role: '', trainer_id: null }, async (client) => {
    const r = await client.query(
      `SELECT id, email, name, role, trainer_id, is_active, mfa_enabled, mfa_secret_enc, last_totp_step
       FROM crm_users
       WHERE id = $1
       LIMIT 1`,
      [challenge.user_id]
    );
    return r.rows[0] || null;
  });

  if (!user || !user.is_active) {
    return { error: 'Account is inactive or unavailable', status: 401 };
  }

  return { challenge, user };
}

authRouter.post('/mfa/verify', mfaLimiter, validateBody(mfaCodeSchema), async (req, res) => {
  try {
    const loaded = await loadPendingChallenge(req, 'verify');
    if (loaded.error) {
      return res.status(loaded.status).json({ error: loaded.error });
    }
    const { challenge, user } = loaded;
    const { code } = req.validatedBody;

    let verifiedVia = null;
    let newTotpStep = null;

    if (user.mfa_secret_enc && /^\d{6}$/.test(code.replace(/\s+/g, ''))) {
      const secret = decryptSecret(user.mfa_secret_enc);
      const totpRes = verifyTotpCode({ token: code, secret, lastTotpStep: user.last_totp_step });
      if (totpRes.valid) {
        verifiedVia = 'totp';
        newTotpStep = totpRes.timeStep;
      } else if (totpRes.replayed) {
        await recordSecurityEvent(pool, {
          eventType: 'mfa_totp_replay_attempt',
          severity: 'high',
          actorUserId: user.id,
          req,
        });
      }
    }

    if (!verifiedVia) {
      const candidateHash = hashRecoveryCode(code);
      const rcRes = await pool.query(
        `UPDATE crm_user_recovery_codes
         SET used_at = NOW()
         WHERE id = (
           SELECT id FROM crm_user_recovery_codes
           WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
           LIMIT 1
         )
         RETURNING id`,
        [user.id, candidateHash]
      );
      if (rcRes.rows.length > 0) {
        verifiedVia = 'recovery_code';
      }
    }

    if (!verifiedVia) {
      await pool.query('UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = $1', [challenge.id]);
      await recordSecurityEvent(pool, {
        eventType: 'mfa_verify_failed',
        severity: 'medium',
        actorUserId: user.id,
        req,
      });
      return res.status(401).json({ error: 'Invalid or already used MFA code' });
    }

    await pool.query('UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1', [challenge.id]);

    if (newTotpStep !== null) {
      await withDbContext({ id: user.id, role: user.role, trainer_id: user.trainer_id }, async (client) => {
        await client.query('UPDATE crm_users SET last_totp_step = $1, updated_at = NOW() WHERE id = $2', [
          newTotpStep,
          user.id,
        ]);
      });
    }

    const { csrfToken } = await createSessionForUser(res, user, req);
    res.clearCookie(MFA_COOKIE_NAME, { path: '/' });
    await recordAudit(pool, {
      actor: user,
      action: 'auth_mfa_login',
      entityType: 'crm_users',
      entityId: user.id,
      changes: { method: verifiedVia },
      req,
    });

    return res.json({ user: sanitizeUser(user), csrfToken });
  } catch (err) {
    console.error('MFA verify error:', err.message);
    return res.status(500).json({ error: 'MFA verification failed' });
  }
});

authRouter.post('/mfa/enroll', mfaLimiter, validateBody(mfaCodeSchema), async (req, res) => {
  try {
    const loaded = await loadPendingChallenge(req, 'enroll');
    if (loaded.error) {
      return res.status(loaded.status).json({ error: loaded.error });
    }
    const { challenge, user } = loaded;
    const { code } = req.validatedBody;

    if (!challenge.pending_secret_enc) {
      return res.status(400).json({ error: 'No pending MFA secret found' });
    }

    const secret = decryptSecret(challenge.pending_secret_enc);
    const totpRes = verifyTotpCode({ token: code, secret, lastTotpStep: null });
    if (!totpRes.valid) {
      await pool.query('UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = $1', [challenge.id]);
      return res.status(401).json({ error: 'Invalid verification code. Please check your authenticator app.' });
    }

    const recoveryCodes = generateRecoveryCodes(8);

    await withDbContext({ id: user.id, role: user.role, trainer_id: user.trainer_id }, async (client) => {
      await client.query(
        `UPDATE crm_users
         SET mfa_enabled = TRUE,
             mfa_secret_enc = $1,
             last_totp_step = $2,
             updated_at = NOW()
         WHERE id = $3`,
        [challenge.pending_secret_enc, totpRes.timeStep, user.id]
      );

      // Invalidate any older unused recovery codes and store fresh hashed codes
      await client.query(
        'UPDATE crm_user_recovery_codes SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [user.id]
      );
      for (const rc of recoveryCodes) {
        await client.query(
          'INSERT INTO crm_user_recovery_codes (user_id, code_hash) VALUES ($1, $2)',
          [user.id, hashRecoveryCode(rc)]
        );
      }
    });

    await pool.query('UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1', [challenge.id]);

    const updatedUser = { ...user, mfa_enabled: true };
    const { csrfToken } = await createSessionForUser(res, updatedUser, req);
    res.clearCookie(MFA_COOKIE_NAME, { path: '/' });
    await recordAudit(pool, {
      actor: updatedUser,
      action: 'auth_mfa_enrolled',
      entityType: 'crm_users',
      entityId: user.id,
      req,
    });

    return res.json({ user: sanitizeUser(updatedUser), csrfToken, recoveryCodes });
  } catch (err) {
    console.error('MFA enroll error:', err.message);
    return res.status(500).json({ error: 'MFA enrollment failed' });
  }
});

authRouter.post('/logout', requireAuth, requireCsrf, async (req, res) => {
  try {
    await pool.query('UPDATE crm_sessions SET revoked_at = NOW() WHERE id = $1', [req.session.id]);
    res.clearCookie(SESSION_COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
    });
    await recordAudit(pool, {
      actor: req.user,
      action: 'auth_logout',
      entityType: 'crm_sessions',
      entityId: req.session.id,
      req,
    });
    return res.json({ success: true });
  } catch (err) {
    console.error('Logout error:', err.message);
    return res.status(500).json({ error: 'Logout failed' });
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  const csrfToken = computeCsrfToken(req.session.id, req.session.csrf_nonce);
  return res.json({ user: sanitizeUser(req.user), csrfToken });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

authRouter.post('/change-password', requireAuth, requireCsrf, validateBody(changePasswordSchema), async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.validatedBody;

    const userRow = await withDbContext(req.user, async (client) => {
      const r = await client.query(
        'SELECT id, password_hash FROM crm_users WHERE id = $1 LIMIT 1',
        [req.user.id]
      );
      return r.rows[0] || null;
    });

    if (!userRow || !userRow.password_hash) {
      return res.status(404).json({ error: 'User account not found' });
    }

    const isCurrentValid = await verifyPassword(userRow.password_hash, currentPassword);
    if (!isCurrentValid) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    const isSameAsOld = await verifyPassword(userRow.password_hash, newPassword);
    if (isSameAsOld) {
      return res.status(400).json({ error: 'New password must be different from your current password' });
    }

    const newHash = await hashPassword(newPassword);
    await withDbContext(req.user, async (client) => {
      await client.query(
        'UPDATE crm_users SET password_hash = $1 WHERE id = $2',
        [newHash, req.user.id]
      );
    });

    await recordAudit(pool, {
      actor: req.user,
      action: 'password_changed',
      entityType: 'crm_users',
      entityId: req.user.id,
      req,
    });

    return res.json({ success: true, message: 'Password updated successfully' });
  } catch (err) {
    console.error('Change password error:', err.message);
    return res.status(500).json({ error: 'Failed to update password' });
  }
});

authRouter.get('/csrf', requireAuth, (req, res) => {
  const csrfToken = computeCsrfToken(req.session.id, req.session.csrf_nonce);
  return res.json({ csrfToken });
});

const forgotPasswordLimiter = createRateLimiter({
  keyPrefix: 'forgot_pw_ip',
  windowMs: 15 * 60 * 1000,
  maxHits: 10,
  failClosed: true,
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(150),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(20).max(256),
  newPassword: z.string().min(10, 'Password must be at least 10 characters').max(200),
});

authRouter.post('/forgot-password', forgotPasswordLimiter, validateBody(forgotPasswordSchema), async (req, res) => {
  const normalizedEmail = req.validatedBody.email.toLowerCase();
  const genericResponse = {
    success: true,
    message: 'If an active account matches that email, a password reset link has been sent.',
  };

  try {
    await ensureEmailTables();
    const userRes = await pool.query('SELECT * FROM auth_get_user_by_email($1)', [normalizedEmail]);
    const user = userRes.rows[0];

    if (!user || !user.is_active) {
      return res.json(genericResponse);
    }

    // Invalidate any prior unused tokens for this user so only the latest token is valid
    await pool.query(
      'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
      [user.id]
    );

    const rawToken = generateRandomToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresMinutes = 20;

    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip)
       VALUES ($1, $2, NOW() + ($3 || ' minutes')::interval, $4::inet)`,
      [user.id, tokenHash, String(expiresMinutes), req.ip || null]
    );

    const baseUrl = String(
      process.env.FRONTEND_URL || process.env.CLIENT_APP_URL || process.env.APP_URL || req.headers.origin || 'http://localhost:5173'
    ).replace(/\/+$/, '');
    const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

    try {
      await sendPasswordResetEmail({
        toEmail: user.email,
        userName: user.name,
        resetUrl,
        expiresMinutes,
        userId: user.id,
      });
    } catch (emailErr) {
      console.warn('Password reset email warning:', emailErr.message);
    }

    await recordSecurityEvent(pool, {
      eventType: 'password_reset_requested',
      severity: 'low',
      actorUserId: user.id,
      req,
      details: { email: user.email },
    });

    return res.json(genericResponse);
  } catch (err) {
    console.error('Forgot password error:', err.message);
    return res.status(500).json({ error: 'Unable to process password reset request' });
  }
});

authRouter.post('/reset-password', forgotPasswordLimiter, validateBody(resetPasswordSchema), async (req, res) => {
  const { token, newPassword } = req.validatedBody;
  try {
    await ensureEmailTables();
    const tokenHash = sha256Hex(token);

    const consumedRes = await pool.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE token_hash = $1
         AND used_at IS NULL
         AND expires_at > NOW()
       RETURNING user_id`,
      [tokenHash]
    );

    const consumed = consumedRes.rows[0];
    if (!consumed) {
      await recordSecurityEvent(pool, {
        eventType: 'password_reset_invalid_or_expired',
        severity: 'medium',
        req,
      });
      return res.status(400).json({ error: 'Password reset link is invalid, expired, or has already been used.' });
    }

    const passwordHash = await hashPassword(newPassword);
    const updatedUser = await withDbContext({ id: consumed.user_id, role: '', trainer_id: null }, async (client) => {
      const r = await client.query(
        `UPDATE crm_users
         SET password_hash = $1,
             failed_login_attempts = 0,
             locked_until = NULL,
             updated_at = NOW()
         WHERE id = $2
         RETURNING id, email, name`,
        [passwordHash, consumed.user_id]
      );
      return r.rows[0] || null;
    });

    await pool.query(
      'UPDATE crm_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
      [consumed.user_id]
    );

    if (updatedUser?.email) {
      sendPasswordChangedEmail({
        toEmail: updatedUser.email,
        userName: updatedUser.name,
        userId: updatedUser.id,
      }).catch((err) => console.warn('Password changed email warning:', err.message));
    }

    await recordAudit(pool, {
      actor: { id: consumed.user_id, email: null, role: null },
      action: 'auth_password_reset_completed',
      entityType: 'crm_users',
      entityId: consumed.user_id,
      req,
    }).catch(() => null);

    return res.json({
      success: true,
      message: 'Your password has been updated. Please sign in with your new password.',
    });
  } catch (err) {
    console.error('Reset password error:', err.message);
    return res.status(500).json({ error: 'Failed to reset password' });
  }
});

const activateAccountSchema = z
  .object({
    token: z.string().trim().min(10, 'Activation token is required').max(500),
    newPassword: z.string().min(10, 'Password must be at least 10 characters').max(200),
    confirmPassword: z.string().min(10, 'Please confirm your password').max(200),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

authRouter.get('/activate-account/validate', forgotPasswordLimiter, async (req, res) => {
  try {
    const token = String(req.query.token || '').trim();
    const result = await validateActivationToken(token);
    if (!result.valid) {
      return res.status(400).json({ success: false, valid: false, error: result.error });
    }
    return res.json({
      success: true,
      valid: true,
      email: result.email,
      name: result.name,
      expiresAt: result.expiresAt,
    });
  } catch (err) {
    console.error('Validate activation token error:', err.message);
    return res.status(500).json({ success: false, valid: false, error: 'Unable to validate activation link' });
  }
});

authRouter.post('/activate-account', forgotPasswordLimiter, validateBody(activateAccountSchema), async (req, res) => {
  try {
    const { token, newPassword } = req.validatedBody;
    const result = await activateStudentAccount({ token, newPassword, req });
    if (!result.success) {
      return res.status(result.status || 400).json({ success: false, error: result.error });
    }
    return res.json({
      success: true,
      message: result.message,
    });
  } catch (err) {
    console.error('Activate student account error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to activate student account' });
  }
});

// ======================== DIRECTOR USER MANAGEMENT ========================
adminRouter.use(requireAuth, requireRole('director'), requireCsrf);

const createUserSchema = z.object({
  email: z.string().trim().email().max(150),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(10).max(200),
  role: z.enum(['director', 'trainer']),
  trainer_id: z.number().int().positive().nullable().optional(),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(['director', 'trainer']).optional(),
  is_active: z.boolean().optional(),
  trainer_id: z.number().int().positive().nullable().optional(),
});

adminRouter.get('/users', async (req, res) => {
  try {
    const rows = await withDbContext(req.user, async (client) => {
      const r = await client.query(
        `SELECT DISTINCT ON (u.id)
           u.id,
           COALESCE(NULLIF(LOWER(TRIM(t.email)), ''), u.email) AS email,
           COALESCE(NULLIF(TRIM(t.name), ''), u.name) AS name,
           u.role,
           COALESCE(u.trainer_id, t.id) AS trainer_id,
           u.is_active,
           u.mfa_enabled,
           u.failed_login_attempts,
           u.locked_until,
           u.created_at
         FROM crm_users u
         LEFT JOIN trainers t
           ON u.trainer_id = t.id
           OR (u.role = 'trainer' AND u.trainer_id IS NULL AND (
             LOWER(TRIM(u.email)) = LOWER(TRIM(COALESCE(t.email, '')))
             OR LOWER(TRIM(u.name)) = LOWER(TRIM(COALESCE(t.name, '')))
           ))
         ORDER BY u.id ASC, (u.trainer_id = t.id) DESC NULLS LAST, t.id DESC`
      );
      return r.rows;
    });
    return res.json(rows);
  } catch (err) {
    console.error('List users error:', err.message);
    return res.status(500).json({ error: 'Failed to load users' });
  }
});

adminRouter.post('/users', validateBody(createUserSchema), async (req, res) => {
  const { email, name, password, role, trainer_id = null } = req.validatedBody;
  const normalizedEmail = email.toLowerCase();

  try {
    const passwordHash = await hashPassword(password);
    const created = await withDbContext(req.user, async (client) => {
      let resolvedTrainerId = trainer_id;
      if (role === 'trainer' && resolvedTrainerId == null) {
        const tMatch = await client.query(
          `SELECT id FROM trainers
           WHERE LOWER(TRIM(COALESCE(email, ''))) = $1
              OR LOWER(TRIM(COALESCE(name, ''))) = LOWER(TRIM($2))
           ORDER BY (LOWER(TRIM(COALESCE(email, ''))) = $1) DESC, id DESC
           LIMIT 1`,
          [normalizedEmail, name]
        );
        if (tMatch.rows[0]?.id) {
          resolvedTrainerId = tMatch.rows[0].id;
        } else {
          // Automatically generate a linked Trainer / Counsellor profile card
          const year = new Date().getFullYear();
          const empPrefix = `EMP-${year}-`;
          const maxEmpRes = await client.query(
            `SELECT COALESCE(MAX(CAST(NULLIF(regexp_replace(employee_id, '[^0-9]', '', 'g'), '') AS INTEGER)), 0) AS max_seq
             FROM trainers
             WHERE employee_id LIKE $1`,
            [`${empPrefix}%`]
          );
          const countRes = await client.query(`SELECT COALESCE(MAX(id), 0) AS max_id FROM trainers`);
          const nextNum = Math.max(
            Number(maxEmpRes.rows[0]?.max_seq || 0) % 10000,
            Number(countRes.rows[0]?.max_id || 0)
          ) + 1;
          const empId = `${empPrefix}${String(nextNum).padStart(3, '0')}`;
          const mappedRole = 'Technical Trainer';
          const mappedDept = 'Academic Faculty';
          const joiningDate = new Date().toISOString().split('T')[0];

          const newTrainerRes = await client.query(
            `INSERT INTO trainers (
               employee_id, name, role, department, phone, email, qualification, experience, bio,
               status, skills, assigned_courses, assigned_batches, schedule, joining_date
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $11)
             RETURNING id`,
            [empId, name.trim(), mappedRole, mappedDept, '', normalizedEmail, '', '2+ Years', '', 'Full Time', joiningDate]
          );
          if (newTrainerRes.rows[0]?.id) {
            resolvedTrainerId = newTrainerRes.rows[0].id;
          }
        }
      }
      const r = await client.query(
        `INSERT INTO crm_users (email, name, password_hash, role, trainer_id, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         RETURNING id, email, name, role, trainer_id, is_active, mfa_enabled, created_at`,
        [normalizedEmail, name, passwordHash, role, resolvedTrainerId]
      );
      return r.rows[0];
    });

    await recordAudit(pool, {
      actor: req.user,
      action: 'user_created',
      entityType: 'crm_users',
      entityId: created.id,
      changes: { email: normalizedEmail, role, trainer_id: created.trainer_id },
      req,
    });
    return res.status(201).json(created);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A user with this email already exists' });
    }
    console.error('Create user error:', err.message);
    return res.status(500).json({ error: 'Failed to create user' });
  }
});

adminRouter.put('/users/:id', validateParams(intIdParamSchema), validateBody(updateUserSchema), async (req, res) => {
  const targetId = req.validatedParams.id;
  const { name, role, is_active, trainer_id } = req.validatedBody;

  if (targetId === req.user.id && (role !== undefined || is_active !== undefined)) {
    return res.status(403).json({ error: 'Users cannot modify their own role or active status' });
  }

  try {
    const updated = await withDbContext(req.user, async (client) => {
      const r = await client.query(
        `UPDATE crm_users
         SET name = COALESCE($1, name),
             role = COALESCE($2, role),
             is_active = COALESCE($3, is_active),
             trainer_id = CASE WHEN $4::boolean THEN $5 ELSE trainer_id END,
             updated_at = NOW()
         WHERE id = $6
         RETURNING id, email, name, role, trainer_id, is_active, mfa_enabled, created_at`,
        [name ?? null, role ?? null, is_active ?? null, trainer_id !== undefined, trainer_id ?? null, targetId]
      );
      return r.rows[0] || null;
    });

    if (!updated) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (is_active === false) {
      await pool.query('UPDATE crm_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
        targetId,
      ]);
    }

    await recordAudit(pool, {
      actor: req.user,
      action: 'user_updated',
      entityType: 'crm_users',
      entityId: targetId,
      changes: { name, role, is_active, trainer_id },
      req,
    });
    return res.json(updated);
  } catch (err) {
    if (err.code === '42501') {
      return res.status(403).json({ error: 'Forbidden user modification' });
    }
    console.error('Update user error:', err.message);
    return res.status(500).json({ error: 'Failed to update user' });
  }
});

adminRouter.post('/users/:id/reset-mfa', validateParams(intIdParamSchema), async (req, res) => {
  const targetId = req.validatedParams.id;
  try {
    const updated = await withDbContext(req.user, async (client) => {
      const r = await client.query(
        `UPDATE crm_users
         SET mfa_enabled = FALSE, mfa_secret_enc = NULL, last_totp_step = NULL, updated_at = NOW()
         WHERE id = $1
         RETURNING id, email`,
        [targetId]
      );
      return r.rows[0] || null;
    });
    if (!updated) {
      return res.status(404).json({ error: 'User not found' });
    }

    await pool.query('UPDATE crm_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
      targetId,
    ]);
    await recordAudit(pool, {
      actor: req.user,
      action: 'user_mfa_reset',
      entityType: 'crm_users',
      entityId: targetId,
      req,
    });
    return res.json({ success: true });
  } catch (err) {
    console.error('Reset MFA error:', err.message);
    return res.status(500).json({ error: 'Failed to reset MFA' });
  }
});

export { authRouter, adminRouter };

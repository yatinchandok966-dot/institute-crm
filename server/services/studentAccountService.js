import { pool, withDbContext } from '../db.js';
import { ensureStudentAuthTables } from '../utils/studentAuthTables.js';
import { ensureEmailTables } from '../utils/emailTables.js';
import { generateRandomToken, hashPassword, sha256Hex } from '../utils/crypto.js';
import { isDeliverableEmail, sendStudentActivationEmail } from './emailService.js';
import { recordAudit, recordSecurityEvent } from '../utils/audit.js';

const ACTIVATION_EXPIRY_HOURS = 24;

function getClientBaseUrl(req) {
  return String(
    process.env.FRONTEND_URL ||
      process.env.CLIENT_APP_URL ||
      process.env.APP_URL ||
      req?.headers?.origin ||
      'http://localhost:5173'
  ).replace(/\/+$/, '');
}

async function updateStudentEmailTracking(studentId, { status, sentAt = false, error = null }) {
  if (!studentId) return;
  await withDbContext({ id: 0, role: 'director', trainer_id: null }, (client) =>
    client.query(
      `UPDATE students
       SET activation_email_status = $2,
           activation_email_sent_at = CASE WHEN $3::boolean THEN NOW() ELSE activation_email_sent_at END,
           activation_email_error = $4
       WHERE id = $1`,
      [studentId, status, Boolean(sentAt), error ? String(error).slice(0, 500) : null]
    )
  ).catch((err) => console.warn('Update student activation tracking warning:', err.message));
}

/**
 * Creates (or reuses) a pending student authentication account in crm_users,
 * generates a single-use time-limited activation token, and sends the Brevo activation email.
 */
export async function provisionStudentAccountAndSendActivation({
  studentId,
  email,
  name,
  studentIdCode = '',
  admissionNo = '',
  course = '',
  actor = null,
  req = null,
  isResend = false,
}) {
  if (!studentId) {
    return { success: false, status: 'skipped', error: 'Student record ID is required.' };
  }

  await Promise.all([ensureStudentAuthTables(), ensureEmailTables()]);

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || 'Student').trim() || 'Student';

  if (!isDeliverableEmail(cleanEmail)) {
    await updateStudentEmailTracking(studentId, {
      status: 'skipped',
      error: 'No valid student email address',
    });
    return {
      success: false,
      accountStatus: 'Not Created',
      emailStatus: 'skipped',
      error: 'Student does not have a valid deliverable email address.',
    };
  }

  const accountRes = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
    const existingRes = await client.query(
      `SELECT id, email, name, role, student_id, is_active, activated_at
       FROM crm_users
       WHERE student_id = $1 OR LOWER(TRIM(email)) = $2
       ORDER BY (student_id = $1) DESC
       LIMIT 1`,
      [studentId, cleanEmail]
    );

    const existing = existingRes.rows[0];
    if (existing) {
      if (existing.role !== 'student') {
        return { conflictStaff: true, existing };
      }
      if (existing.is_active) {
        if (!existing.student_id) {
          await client.query('UPDATE crm_users SET student_id = $1, updated_at = NOW() WHERE id = $2', [
            studentId,
            existing.id,
          ]);
        }
        return { alreadyActive: true, user: existing };
      }
      // Pending student account exists — link student_id if needed and update email/name if safe
      if (!existing.student_id) {
        await client.query('UPDATE crm_users SET student_id = $1, updated_at = NOW() WHERE id = $2', [
          studentId,
          existing.id,
        ]);
      }
      return { user: existing, reused: true };
    }

    const unactivatedPlaceholderHash = `!unactivated:${generateRandomToken(32)}`;
    const insRes = await client.query(
      `INSERT INTO crm_users (email, name, password_hash, role, student_id, is_active, mfa_enabled)
       VALUES ($1, $2, $3, 'student', $4, FALSE, FALSE)
       RETURNING id, email, name, role, student_id, is_active, activated_at`,
      [cleanEmail, cleanName, unactivatedPlaceholderHash, studentId]
    );
    return { user: insRes.rows[0], created: true };
  });

  if (accountRes.conflictStaff) {
    const msg = 'Email is already associated with a staff account.';
    await updateStudentEmailTracking(studentId, { status: 'failed', error: msg });
    return {
      success: false,
      accountStatus: 'Not Created',
      emailStatus: 'failed',
      error: msg,
    };
  }

  if (accountRes.alreadyActive) {
    return {
      success: false,
      alreadyActive: true,
      accountStatus: 'Active',
      activationDate: accountRes.user.activated_at || null,
      error: 'Student account is already active.',
    };
  }

  const user = accountRes.user;

  // Invalidate any previous unused activation tokens for this user
  await pool.query(
    'UPDATE student_activation_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
    [user.id]
  );

  const rawToken = generateRandomToken(32);
  const tokenHash = sha256Hex(rawToken);

  await pool.query(
    `INSERT INTO student_activation_tokens (user_id, student_id, token_hash, expires_at, created_by)
     VALUES ($1, $2, $3, NOW() + ($4 || ' hours')::interval, $5)`,
    [user.id, studentId, tokenHash, String(ACTIVATION_EXPIRY_HOURS), actor?.id ?? null]
  );

  const baseUrl = getClientBaseUrl(req);
  const activationUrl = `${baseUrl}/activate-account?token=${encodeURIComponent(rawToken)}`;

  let mailRes = { sent: false, skipped: false, error: null };
  try {
    mailRes = await sendStudentActivationEmail({
      toEmail: cleanEmail,
      studentName: cleanName,
      studentIdCode,
      admissionNo,
      course,
      activationUrl,
      expiresHours: ACTIVATION_EXPIRY_HOURS,
      studentId,
    });
  } catch (err) {
    mailRes = { sent: false, skipped: false, error: err.message };
  }

  const emailStatus = mailRes?.sent ? 'sent' : mailRes?.skipped ? 'skipped' : 'failed';
  await updateStudentEmailTracking(studentId, {
    status: emailStatus,
    sentAt: Boolean(mailRes?.sent),
    error: mailRes?.sent ? null : mailRes?.error || mailRes?.reason || 'Email delivery failed',
  });

  await recordAudit(pool, {
    actor: actor || { id: null, email: 'system', role: 'system' },
    action: isResend ? 'student_activation_email_resent' : 'student_account_provisioned',
    entityType: 'crm_users',
    entityId: user.id,
    changes: {
      studentId,
      email: cleanEmail,
      emailStatus,
      accountCreated: Boolean(accountRes.created),
    },
    req,
  }).catch(() => null);

  return {
    success: Boolean(mailRes?.sent),
    userId: user.id,
    accountStatus: 'Pending Activation',
    emailStatus,
    error: mailRes?.sent ? null : mailRes?.error || mailRes?.reason || 'Failed to send activation email',
  };
}

/**
 * Validates a student activation token without consuming it.
 */
export async function validateActivationToken(rawToken) {
  await ensureStudentAuthTables();
  const cleanToken = String(rawToken || '').trim();
  if (!cleanToken || cleanToken.length < 10) {
    return { valid: false, error: 'Activation token is missing or invalid.' };
  }

  const tokenHash = sha256Hex(cleanToken);
  const res = await withDbContext({ id: 0, role: 'director', trainer_id: null }, (client) =>
    client.query(
      `SELECT t.id, t.user_id, t.student_id, t.expires_at, t.used_at,
              u.email, u.name, u.is_active, u.role
       FROM student_activation_tokens t
       JOIN crm_users u ON u.id = t.user_id
       WHERE t.token_hash = $1
       LIMIT 1`,
      [tokenHash]
    )
  );

  const row = res.rows[0];
  if (!row) {
    return { valid: false, error: 'Activation link is invalid.' };
  }
  if (row.used_at) {
    return { valid: false, error: 'This activation link has already been used.' };
  }
  if (Date.now() > new Date(row.expires_at).getTime()) {
    return { valid: false, error: 'This activation link has expired. Please request a new one from your administrator.' };
  }
  if (row.is_active) {
    return { valid: false, error: 'This account is already activated. Please sign in.' };
  }

  return {
    valid: true,
    email: row.email,
    name: row.name,
    expiresAt: row.expires_at,
  };
}

/**
 * Consumes a single-use activation token, hashes and saves the new password,
 * and activates the student's crm_users account.
 */
export async function activateStudentAccount({ token, newPassword, req = null }) {
  await ensureStudentAuthTables();
  const cleanToken = String(token || '').trim();
  const tokenHash = sha256Hex(cleanToken);

  const consumedRes = await pool.query(
    `UPDATE student_activation_tokens
     SET used_at = NOW()
     WHERE token_hash = $1
       AND used_at IS NULL
       AND expires_at > NOW()
     RETURNING user_id, student_id`,
    [tokenHash]
  );

  const consumed = consumedRes.rows[0];
  if (!consumed) {
    await recordSecurityEvent(pool, {
      eventType: 'student_activation_invalid_or_expired',
      severity: 'medium',
      req,
    });
    return {
      success: false,
      status: 400,
      error: 'Activation link is invalid, expired, or has already been used.',
    };
  }

  const passwordHash = await hashPassword(newPassword);

  // Use director context (app.user_id = 0 != consumed.user_id) so RLS & self-escalation trigger allow activation
  const updatedUser = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
    const r = await client.query(
      `UPDATE crm_users
       SET password_hash = $1,
           is_active = TRUE,
           activated_at = COALESCE(activated_at, NOW()),
           failed_login_attempts = 0,
           locked_until = NULL,
           updated_at = NOW()
       WHERE id = $2 AND role = 'student'
       RETURNING id, email, name, student_id, activated_at`,
      [passwordHash, consumed.user_id]
    );
    return r.rows[0] || null;
  });

  if (!updatedUser) {
    return {
      success: false,
      status: 404,
      error: 'Student account could not be found.',
    };
  }

  // Invalidate any other unused tokens for this user
  await pool.query(
    'UPDATE student_activation_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
    [consumed.user_id]
  );

  await recordAudit(pool, {
    actor: { id: updatedUser.id, email: updatedUser.email, role: 'student' },
    action: 'student_account_activated',
    entityType: 'crm_users',
    entityId: updatedUser.id,
    changes: { studentId: updatedUser.student_id, activatedAt: updatedUser.activated_at },
    req,
  }).catch(() => null);

  return {
    success: true,
    user: updatedUser,
    message: 'Your student account has been activated. Please sign in with your new password.',
  };
}

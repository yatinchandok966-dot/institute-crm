import axios from 'axios';
import { pool } from '../db.js';
import { ensureEmailTables } from '../utils/emailTables.js';

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isBrevoConfigured() {
  return Boolean(
    process.env.BREVO_API_KEY &&
      isValidEmail(process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM_EMAIL || '')
  );
}

export function shouldSuppressRealEmail({ allowInTest = false } = {}) {
  if (process.env.DISABLE_OUTBOUND_EMAIL === 'true') return true;
  if (allowInTest) return false;
  return (
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.argv.includes('--test')
  );
}

export function wrapBrandedEmailHtml({ subject, heading, bodyHtml, footerText }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:16px;background-color:#f8fafc;">
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
    <div style="background: #4f46e5; padding: 20px 24px; color: #ffffff;">
      <div style="font-size: 17px; font-weight: 700;">${escapeHtml(heading || 'EduPulse Academy')}</div>
      <div style="font-size: 12px; color: #e0e7ff; margin-top: 4px;">${escapeHtml(subject)}</div>
    </div>
    <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.65;">
      ${bodyHtml}
    </div>
    <div style="background: #f8fafc; padding: 14px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
      ${footerText || 'Sent by <strong>EduPulse CRM</strong>'}
    </div>
  </div>
</body>
</html>`;
}

export async function recordEmailHistory({
  emailType = 'transactional',
  recipientEmail,
  recipientName = '',
  subject,
  status,
  provider = 'brevo',
  messageId = null,
  errorDetails = null,
  relatedEntityType = null,
  relatedEntityId = null,
}) {
  if (!recipientEmail) return null;
  try {
    await ensureEmailTables();
    const res = await pool.query(
      `INSERT INTO email_history (
         email_type, recipient_email, recipient_name, subject, status,
         provider, message_id, error_details, related_entity_type, related_entity_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, created_at`,
      [
        String(emailType).slice(0, 50),
        String(recipientEmail).trim().slice(0, 150),
        String(recipientName || '').trim().slice(0, 150),
        String(subject || '(No Subject)').slice(0, 255),
        String(status).slice(0, 30),
        String(provider).slice(0, 40),
        messageId ? String(messageId).slice(0, 255) : null,
        errorDetails ? String(errorDetails).slice(0, 1000) : null,
        relatedEntityType ? String(relatedEntityType).slice(0, 50) : null,
        relatedEntityId != null ? String(relatedEntityId).slice(0, 80) : null,
      ]
    );
    return res.rows[0] || null;
  } catch (err) {
    console.warn('Email history logging warning:', err.message);
    return null;
  }
}

/**
 * Reusable Brevo Transactional Email sender powered by Axios.
 * Persists delivery status, Brevo messageId, error details, and timestamp to PostgreSQL `email_history`.
 */
export async function sendBrevoEmail({
  toEmail,
  toName = '',
  subject,
  htmlContent,
  textContent,
  senderName,
  senderEmail,
  replyToEmail,
  replyToName,
  emailType = 'transactional',
  relatedEntityType = null,
  relatedEntityId = null,
  allowInTest = false,
  httpClient = axios,
}) {
  const cleanTo = String(toEmail || '').trim();
  const cleanSubject = String(subject || 'EduPulse Notification').trim().slice(0, 255);
  const cleanToName = String(toName || cleanTo).trim();

  if (!isValidEmail(cleanTo)) {
    const errorMsg = 'A valid recipient email address is required.';
    if (cleanTo) {
      await recordEmailHistory({
        emailType,
        recipientEmail: cleanTo,
        recipientName: cleanToName,
        subject: cleanSubject,
        status: 'failed',
        provider: 'brevo',
        errorDetails: errorMsg,
        relatedEntityType,
        relatedEntityId,
      });
    }
    return {
      sent: false,
      configured: isBrevoConfigured(),
      provider: 'brevo',
      messageId: null,
      error: errorMsg,
    };
  }

  const apiKey = process.env.BREVO_API_KEY;
  const resolvedSenderEmail = String(
    senderEmail || process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM_EMAIL || ''
  ).trim();
  const resolvedSenderName = String(
    senderName || process.env.BREVO_SENDER_NAME || 'EduPulse Academy'
  ).trim();

  if (!apiKey || !isValidEmail(resolvedSenderEmail)) {
    const errorMsg = 'BREVO_API_KEY and valid BREVO_SENDER_EMAIL must be configured on the backend.';
    await recordEmailHistory({
      emailType,
      recipientEmail: cleanTo,
      recipientName: cleanToName,
      subject: cleanSubject,
      status: 'skipped',
      provider: 'brevo',
      errorDetails: errorMsg,
      relatedEntityType,
      relatedEntityId,
    });
    return {
      sent: false,
      configured: false,
      provider: 'brevo',
      messageId: null,
      error: errorMsg,
    };
  }

  if (shouldSuppressRealEmail({ allowInTest })) {
    return {
      sent: false,
      skipped: true,
      configured: true,
      provider: 'brevo',
      messageId: null,
      error: 'Outbound email sending is suppressed in test environment.',
    };
  }

  const finalText = String(textContent || '').trim() || cleanSubject;
  const finalHtml =
    htmlContent ||
    wrapBrandedEmailHtml({
      subject: cleanSubject,
      heading: resolvedSenderName,
      bodyHtml: `<p>${escapeHtml(finalText).replace(/\r?\n/g, '<br />')}</p>`,
    });

  const rawReplyTo = isValidEmail(replyToEmail) ? replyToEmail.trim() : '';
  const isPlaceholderReplyTo = /@(edupulse\.org|institute\.local|example\.com)$/i.test(rawReplyTo);
  const resolvedReplyTo = !isPlaceholderReplyTo && rawReplyTo ? rawReplyTo : resolvedSenderEmail;

  const payload = {
    sender: {
      name: resolvedSenderName,
      email: resolvedSenderEmail,
    },
    to: [
      {
        email: cleanTo,
        name: cleanToName,
      },
    ],
    replyTo: {
      email: resolvedReplyTo,
      name: String((!isPlaceholderReplyTo && replyToName) || resolvedSenderName).trim(),
    },
    subject: cleanSubject,
    htmlContent: finalHtml,
    textContent: finalText,
  };

  try {
    const response = await httpClient.post(BREVO_API_URL, payload, {
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey,
      },
      timeout: 10000,
    });

    const messageId = response?.data?.messageId || null;
    await recordEmailHistory({
      emailType,
      recipientEmail: cleanTo,
      recipientName: cleanToName,
      subject: cleanSubject,
      status: 'sent',
      provider: 'brevo',
      messageId,
      relatedEntityType,
      relatedEntityId,
    });

    return {
      sent: true,
      configured: true,
      provider: 'brevo',
      messageId,
    };
  } catch (err) {
    const apiErrMsg =
      err?.response?.data?.message ||
      err?.response?.data?.code ||
      err?.message ||
      'Brevo transactional email request failed';

    await recordEmailHistory({
      emailType,
      recipientEmail: cleanTo,
      recipientName: cleanToName,
      subject: cleanSubject,
      status: 'failed',
      provider: 'brevo',
      errorDetails: apiErrMsg,
      relatedEntityType,
      relatedEntityId,
    });

    return {
      sent: false,
      configured: true,
      provider: 'brevo',
      messageId: null,
      error: String(apiErrMsg),
    };
  }
}

export async function sendStudentWelcomeEmail({
  toEmail,
  studentName,
  studentIdCode,
  admissionNo,
  course,
  batch,
  studentId = null,
}) {
  if (!isValidEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid student email provided' };
  }

  const safeName = studentName || 'Student';
  const subject = `Welcome to EduPulse Academy${course ? ` — ${course}` : ''}!`;
  const textContent = [
    `Dear ${safeName},`,
    '',
    `Welcome to EduPulse Academy! Your student registration is confirmed.`,
    studentIdCode ? `Student ID: ${studentIdCode}` : null,
    admissionNo ? `Admission No: ${admissionNo}` : null,
    course ? `Program: ${course}` : null,
    batch ? `Batch: ${batch}` : null,
    '',
    `Our academic and admissions team will share your schedule and onboarding instructions shortly.`,
    '',
    `Best regards,`,
    process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk',
  ]
    .filter((line) => line !== null)
    .join('\n');

  const detailsRows = [
    studentIdCode ? `<li><strong>Student ID:</strong> ${escapeHtml(studentIdCode)}</li>` : '',
    admissionNo ? `<li><strong>Admission No:</strong> ${escapeHtml(admissionNo)}</li>` : '',
    course ? `<li><strong>Course:</strong> ${escapeHtml(course)}</li>` : '',
    batch ? `<li><strong>Batch:</strong> ${escapeHtml(batch)}</li>` : '',
  ]
    .filter(Boolean)
    .join('');

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>Welcome to <strong>EduPulse Academy</strong>! Your student registration has been successfully completed.</p>
    ${detailsRows ? `<ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsRows}</ul>` : ''}
    <p>Our academic coordinator will reach out soon with class timings and onboarding instructions.</p>
    <p style="margin-top:20px;">Warm regards,<br /><strong>${escapeHtml(process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk')}</strong></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'Welcome to EduPulse Academy',
      bodyHtml,
    }),
    emailType: 'student_welcome',
    relatedEntityType: 'student',
    relatedEntityId: studentId || studentIdCode || admissionNo,
  });
}

export async function sendLeadAcknowledgementEmail({
  toEmail,
  leadName,
  course,
  source,
  leadId = null,
}) {
  if (!isValidEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid lead email provided' };
  }

  const safeName = leadName || 'Learner';
  const programLabel = course || 'our programs';
  const subject = `Thank you for contacting EduPulse Academy${course ? ` — ${course}` : ''}`;
  const textContent = [
    `Hi ${safeName},`,
    '',
    `Thank you for your inquiry regarding ${programLabel}${source ? ` (received via ${source})` : ''}.`,
    `One of our admissions counselors will review your inquiry and connect with you shortly with course syllabus, batch schedules, and fee details.`,
    '',
    `Warm regards,`,
    process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk',
  ].join('\n');

  const bodyHtml = `
    <p>Hi <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>Thank you for reaching out to <strong>EduPulse Academy</strong> regarding <strong>${escapeHtml(programLabel)}</strong>.</p>
    <p>We have received your inquiry and an admissions counselor will contact you shortly with curriculum details, upcoming batch schedules, and fee options.</p>
    <p style="margin-top:20px;">Warm regards,<br /><strong>${escapeHtml(process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk')}</strong></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'Inquiry Acknowledgement',
      bodyHtml,
    }),
    emailType: 'lead_acknowledgement',
    relatedEntityType: 'lead',
    relatedEntityId: leadId,
  });
}

export async function sendPasswordResetEmail({
  toEmail,
  userName,
  resetUrl,
  expiresMinutes = 30,
  userId = null,
}) {
  const safeName = userName || 'Staff Member';
  const subject = 'Reset Your EduPulse CRM Password';
  const textContent = [
    `Hello ${safeName},`,
    '',
    `We received a request to reset your EduPulse CRM password.`,
    `Use this secure single-use link within ${expiresMinutes} minutes to set a new password:`,
    resetUrl,
    '',
    `If you did not request a password reset, you can safely ignore this email.`,
  ].join('\n');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>We received a request to reset your EduPulse CRM account password. Click the button below to choose a new password:</p>
    <p style="margin:22px 0;">
      <a href="${escapeHtml(resetUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
        Reset Password
      </a>
    </p>
    <p style="font-size:12px;color:#475569;">This link expires in <strong>${Number(expiresMinutes)} minutes</strong> and can only be used once.</p>
    <p style="font-size:12px;color:#64748b;">If you did not request this change, please ignore this email.</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'EduPulse CRM Security',
      bodyHtml,
      footerText: 'Security Notification &bull; EduPulse CRM',
    }),
    emailType: 'password_reset',
    relatedEntityType: 'crm_user',
    relatedEntityId: userId,
  });
}

export async function sendPasswordChangedEmail({
  toEmail,
  userName,
  userId = null,
}) {
  const safeName = userName || 'Staff Member';
  const subject = 'Your EduPulse CRM Password Was Changed';
  const textContent = [
    `Hello ${safeName},`,
    '',
    'Your EduPulse CRM password has been successfully updated.',
    'If you did not make this change, please contact your administrator immediately.',
  ].join('\n');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>Your <strong>EduPulse CRM</strong> password has been successfully updated.</p>
    <p>If you did not make this change, please contact your administrator immediately.</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'Password Updated',
      bodyHtml,
      footerText: 'Security Notification &bull; EduPulse CRM',
    }),
    emailType: 'password_changed',
    relatedEntityType: 'crm_user',
    relatedEntityId: userId,
  });
}

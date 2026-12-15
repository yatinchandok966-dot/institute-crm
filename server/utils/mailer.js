import {
  escapeHtml,
  isValidEmail,
  isBrevoConfigured,
  sendBrevoEmail,
  wrapBrandedEmailHtml,
} from '../services/emailService.js';

export function isEmailDeliveryConfigured() {
  return Boolean(
    isBrevoConfigured() ||
      process.env.BREVO_API_KEY ||
      process.env.RESEND_API_KEY ||
      (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) ||
      (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
  );
}

/**
 * Attempts real email delivery via configured provider:
 * 1) Brevo Transactional REST API (Axios via services/emailService.js)
 * 2) Resend API (RESEND_API_KEY)
 * 3) Gmail SMTP / Custom SMTP via Nodemailer
 */
export async function sendRealLeadEmail({
  toEmail,
  toName,
  fromName,
  fromEmail,
  subject,
  body,
  leadId = null,
}) {
  const cleanTo = String(toEmail || '').trim();
  if (!isValidEmail(cleanTo)) {
    return {
      sent: false,
      configured: isEmailDeliveryConfigured(),
      error: 'A valid student email address is required to send an email.',
    };
  }

  const safeFromName = String(fromName || process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk').trim();
  const safeReplyTo = isValidEmail(fromEmail) ? fromEmail.trim() : undefined;
  const safeBody = escapeHtml(body).replace(/\r?\n/g, '<br />');
  const html = wrapBrandedEmailHtml({
    subject,
    heading: 'EduPulse Academy',
    bodyHtml: safeBody,
    footerText: `Sent by <strong>${escapeHtml(safeFromName)}</strong> &bull; EduPulse CRM`,
  });

  // 1. Brevo Transactional Email API (Axios + PostgreSQL email_history logging)
  if (process.env.BREVO_API_KEY) {
    return sendBrevoEmail({
      toEmail: cleanTo,
      toName: toName || cleanTo,
      subject,
      htmlContent: html,
      textContent: body,
      senderName: safeFromName,
      senderEmail: process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM_EMAIL || safeReplyTo,
      replyToEmail: safeReplyTo,
      replyToName: safeFromName,
      emailType: 'timeline_mail',
      relatedEntityType: leadId ? 'lead' : null,
      relatedEntityId: leadId,
    });
  }

  // 2. Resend API fallback
  if (process.env.RESEND_API_KEY) {
    const senderEmail = process.env.MAIL_FROM_EMAIL || 'onboarding@resend.dev';
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: `${safeFromName} <${senderEmail}>`,
        to: [cleanTo],
        ...(safeReplyTo ? { reply_to: safeReplyTo } : {}),
        subject,
        text: body,
        html,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        sent: false,
        configured: true,
        provider: 'resend',
        error: data?.message || `Resend API error (${resp.status})`,
      };
    }
    return {
      sent: true,
      configured: true,
      provider: 'resend',
      messageId: data?.id || null,
    };
  }

  // 3. Gmail SMTP or Custom SMTP via Nodemailer fallback
  const smtpUser = process.env.GMAIL_USER || process.env.SMTP_USER;
  const smtpPass = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
  const isGmail = Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
  const smtpHost = process.env.SMTP_HOST || (isGmail ? 'smtp.gmail.com' : '');
  const smtpPort = parseInt(process.env.SMTP_PORT || (isGmail ? '465' : '587'), 10);

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const { default: nodemailer } = await import('nodemailer');
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      const fromEnvelope = process.env.MAIL_FROM_EMAIL || smtpUser;
      const info = await transporter.sendMail({
        from: `"${safeFromName}" <${fromEnvelope}>`,
        to: toName ? `"${toName}" <${cleanTo}>` : cleanTo,
        ...(safeReplyTo ? { replyTo: safeReplyTo } : {}),
        subject,
        text: body,
        html,
      });

      return {
        sent: true,
        configured: true,
        provider: isGmail ? 'gmail_smtp' : 'smtp',
        messageId: info?.messageId || null,
      };
    } catch (err) {
      return {
        sent: false,
        configured: true,
        provider: isGmail ? 'gmail_smtp' : 'smtp',
        error: err.message || 'SMTP send failed',
      };
    }
  }

  return {
    sent: false,
    configured: false,
    provider: 'none',
    error: 'No server email provider configured in .env',
  };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function buildHtmlEmail({ toName, fromName, subject, body }) {
  const safeBody = escapeHtml(body).replace(/\r?\n/g, '<br />');
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
      <div style="background: #4f46e5; padding: 18px 24px; color: #ffffff;">
        <div style="font-size: 16px; font-weight: 700;">EduPulse Academy</div>
        <div style="font-size: 12px; color: #e0e7ff; margin-top: 2px;">${escapeHtml(subject)}</div>
      </div>
      <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.6;">
        ${safeBody}
      </div>
      <div style="background: #f8fafc; padding: 14px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
        Sent by <strong>${escapeHtml(fromName || 'Admissions Desk')}</strong> &bull; EduPulse CRM
      </div>
    </div>
  `;
}

export function isEmailDeliveryConfigured() {
  return Boolean(
    process.env.BREVO_API_KEY ||
    process.env.RESEND_API_KEY ||
    (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) ||
    (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
  );
}

/**
 * Attempts real email delivery via configured provider:
 * 1) Brevo API (BREVO_API_KEY)
 * 2) Resend API (RESEND_API_KEY)
 * 3) Gmail SMTP (GMAIL_USER + GMAIL_APP_PASSWORD)
 * 4) Generic SMTP (SMTP_HOST + SMTP_PORT + SMTP_USER + SMTP_PASS)
 */
export async function sendRealLeadEmail({
  toEmail,
  toName,
  fromName,
  fromEmail,
  subject,
  body,
}) {
  const cleanTo = String(toEmail || '').trim();
  if (!isValidEmail(cleanTo)) {
    return {
      sent: false,
      configured: isEmailDeliveryConfigured(),
      error: 'A valid student email address is required to send an email.',
    };
  }

  const safeFromName = String(fromName || 'EduPulse Admissions Desk').trim();
  const safeReplyTo = isValidEmail(fromEmail) ? fromEmail.trim() : undefined;
  const html = buildHtmlEmail({ toName, fromName: safeFromName, subject, body });

  // 1. Brevo Transactional Email API
  if (process.env.BREVO_API_KEY) {
    const senderEmail = process.env.MAIL_FROM_EMAIL || process.env.BREVO_SENDER_EMAIL || safeReplyTo || 'admissions@edupulse.org';
    const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'content-type': 'application/json',
        'api-key': process.env.BREVO_API_KEY,
      },
      body: JSON.stringify({
        sender: { name: safeFromName, email: senderEmail },
        to: [{ email: cleanTo, name: toName || cleanTo }],
        ...(safeReplyTo ? { replyTo: { email: safeReplyTo, name: safeFromName } } : {}),
        subject,
        textContent: body,
        htmlContent: html,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        sent: false,
        configured: true,
        provider: 'brevo',
        error: data?.message || `Brevo API error (${resp.status})`,
      };
    }
    return {
      sent: true,
      configured: true,
      provider: 'brevo',
      messageId: data?.messageId || null,
    };
  }

  // 2. Resend API
  if (process.env.RESEND_API_KEY) {
    const senderEmail = process.env.MAIL_FROM_EMAIL || 'onboarding@resend.dev';
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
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

  // 3. Gmail SMTP or Custom SMTP via Nodemailer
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

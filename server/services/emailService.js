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

export function isPlaceholderEmail(email) {
  return typeof email === 'string' && /@([^@]+\.)?(local|invalid)$/i.test(email.trim());
}

export function isDeliverableEmail(email) {
  return isValidEmail(email) && !isPlaceholderEmail(email);
}

function formatMoneyINR(amount) {
  const num = Number(amount) || 0;
  try {
    return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(num);
  } catch {
    return String(num);
  }
}

function cleanEnvVal(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

export function isBrevoConfigured() {
  return Boolean(
    cleanEnvVal(process.env.BREVO_API_KEY) &&
      isValidEmail(cleanEnvVal(process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM_EMAIL || ''))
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
  eventKey = null,
}) {
  if (!recipientEmail) return null;
  try {
    await ensureEmailTables();
    const res = await pool.query(
      `INSERT INTO email_history (
         email_type, recipient_email, recipient_name, subject, status,
         provider, message_id, error_details, related_entity_type, related_entity_id, event_key
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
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
        eventKey ? String(eventKey).slice(0, 180) : null,
      ]
    );
    return res.rows[0] || null;
  } catch (err) {
    console.warn('Email history logging warning:', err.message);
    return null;
  }
}

export async function hasSentEmailForEvent(eventKey) {
  if (!eventKey) return false;
  try {
    await ensureEmailTables();
    const res = await pool.query(
      "SELECT 1 FROM email_history WHERE event_key = $1 AND status = 'sent' LIMIT 1",
      [String(eventKey).slice(0, 180)]
    );
    return res.rows.length > 0;
  } catch {
    return false;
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
  eventKey = null,
  allowInTest = false,
  httpClient = axios,
}) {
  const cleanTo = String(toEmail || '').trim();
  const cleanSubject = String(subject || 'EduPulse Notification').trim().slice(0, 255);
  const cleanToName = String(toName || cleanTo).trim();

  if (!isDeliverableEmail(cleanTo)) {
    const errorMsg = 'A valid deliverable recipient email address is required.';
    if (cleanTo && !isPlaceholderEmail(cleanTo)) {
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
        eventKey,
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

  const apiKey = cleanEnvVal(process.env.BREVO_API_KEY);
  const resolvedSenderEmail = cleanEnvVal(
    senderEmail || process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM_EMAIL || ''
  );
  const resolvedSenderName =
    cleanEnvVal(senderName || process.env.BREVO_SENDER_NAME || '') || 'EduPulse Academy';

  if (!apiKey || !isValidEmail(resolvedSenderEmail)) {
    const errorMsg =
      'BREVO_API_KEY and valid BREVO_SENDER_EMAIL must be configured on the backend server environment.';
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
      eventKey,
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
      eventKey,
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
      eventKey,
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
  paidAmount = 0,
  dueAmount = 0,
  paymentPlan = '',
  studentId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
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
    Number(paidAmount) > 0 ? `Fee Paid: ₹${formatMoneyINR(paidAmount)}` : null,
    Number(dueAmount) > 0 ? `Remaining Balance: ₹${formatMoneyINR(dueAmount)}${paymentPlan ? ` (${paymentPlan})` : ''}` : null,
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
    Number(paidAmount) > 0 ? `<li><strong>Fee Paid:</strong> ₹${escapeHtml(formatMoneyINR(paidAmount))}</li>` : '',
    Number(dueAmount) > 0
      ? `<li><strong>Remaining Balance:</strong> ₹${escapeHtml(formatMoneyINR(dueAmount))}${paymentPlan ? ` (${escapeHtml(paymentPlan)})` : ''}</li>`
      : '',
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

export async function sendFeeInstallmentAlertEmail({
  eventKey,
  alertKind = 'due_today', // 'due_today' | 'overdue' | 'pending'
  toEmail,
  studentName,
  studentIdCode,
  course,
  installmentNumber = '1 of 1',
  installmentAmount = 0,
  remainingDue = 0,
  dueDate = '',
  studentId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid student email provided' };
  }
  if (eventKey && (await hasSentEmailForEvent(eventKey))) {
    return { sent: false, skipped: true, reason: 'Alert already emailed for this eventKey' };
  }

  const safeName = studentName || 'Student';
  const programLabel = course || 'your enrolled course';
  const isOverdue = alertKind === 'overdue';
  const isDueToday = alertKind === 'due_today';

  const subject = isOverdue
    ? `Overdue Fee Installment Reminder — ${course || 'EduPulse Academy'}`
    : isDueToday
      ? `Fee Installment Due Today — ${course || 'EduPulse Academy'}`
      : `Fee Installment Reminder — ${course || 'EduPulse Academy'}`;

  const heading = isOverdue
    ? 'Overdue Fee Installment Alert'
    : isDueToday
      ? 'Fee Installment Due Today'
      : 'Upcoming Fee Installment Reminder';

  const leadParagraph = isOverdue
    ? `This is a reminder that your fee installment (${installmentNumber}) for ${programLabel} has remained unpaid since ${dueDate}.`
    : isDueToday
      ? `This is a friendly reminder that your fee installment (${installmentNumber}) for ${programLabel} is due today (${dueDate}).`
      : `You have an upcoming fee balance for ${programLabel}${dueDate ? ` (next due date: ${dueDate})` : ''}.`;

  const textContent = [
    `Dear ${safeName},`,
    '',
    leadParagraph,
    studentIdCode ? `Student ID: ${studentIdCode}` : null,
    `Installment: ${installmentNumber}`,
    `Installment Amount: ₹${formatMoneyINR(installmentAmount || remainingDue)}`,
    `Total Remaining Due: ₹${formatMoneyINR(remainingDue)}`,
    dueDate ? `Due Date: ${dueDate}` : null,
    '',
    `Kindly complete your payment at the accounts desk or via your assigned payment mode. Please ignore if already paid.`,
    '',
    `Warm regards,`,
    process.env.BREVO_SENDER_NAME || 'EduPulse Accounts Desk',
  ]
    .filter((line) => line !== null)
    .join('\n');

  const detailsRows = [
    studentIdCode ? `<li><strong>Student ID:</strong> ${escapeHtml(studentIdCode)}</li>` : '',
    `<li><strong>Course:</strong> ${escapeHtml(programLabel)}</li>`,
    `<li><strong>Installment:</strong> ${escapeHtml(installmentNumber)}</li>`,
    `<li><strong>Installment Amount:</strong> ₹${escapeHtml(formatMoneyINR(installmentAmount || remainingDue))}</li>`,
    `<li><strong>Total Remaining Balance:</strong> ₹${escapeHtml(formatMoneyINR(remainingDue))}</li>`,
    dueDate ? `<li><strong>Due Date:</strong> ${escapeHtml(dueDate)}</li>` : '',
  ]
    .filter(Boolean)
    .join('');

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>${escapeHtml(leadParagraph)}</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsRows}</ul>
    <p>Kindly complete your installment payment at your earliest convenience. If you have already made the payment, please disregard this notice.</p>
    <p style="margin-top:20px;">Warm regards,<br /><strong>${escapeHtml(process.env.BREVO_SENDER_NAME || 'EduPulse Accounts Desk')}</strong></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({ subject, heading, bodyHtml }),
    emailType: `fee_alert_${alertKind}`,
    relatedEntityType: 'student',
    relatedEntityId: studentId || studentIdCode,
    eventKey,
  });
}

export async function sendStudentFeePaymentEmail({
  toEmail,
  studentName,
  studentIdCode,
  receiptNo,
  amountPaid = 0,
  remainingDue = 0,
  paymentMode = 'UPI',
  course = '',
  studentId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid student email provided' };
  }

  const safeName = studentName || 'Student';
  const subject = `Fee Payment Receipt (${receiptNo}) — EduPulse Academy`;
  const statusLine =
    Number(remainingDue) > 0
      ? `Remaining fee balance: ₹${formatMoneyINR(remainingDue)}.`
      : `Your course fee balance is now paid in full.`;

  const textContent = [
    `Dear ${safeName},`,
    '',
    `We have received your fee payment of ₹${formatMoneyINR(amountPaid)}${course ? ` for ${course}` : ''}.`,
    `Receipt No: ${receiptNo}`,
    studentIdCode ? `Student ID: ${studentIdCode}` : null,
    `Payment Mode: ${paymentMode}`,
    statusLine,
    '',
    `Thank you!`,
    process.env.BREVO_SENDER_NAME || 'EduPulse Accounts Desk',
  ]
    .filter((line) => line !== null)
    .join('\n');

  const detailsRows = [
    `<li><strong>Receipt No:</strong> ${escapeHtml(receiptNo)}</li>`,
    studentIdCode ? `<li><strong>Student ID:</strong> ${escapeHtml(studentIdCode)}</li>` : '',
    course ? `<li><strong>Course:</strong> ${escapeHtml(course)}</li>` : '',
    `<li><strong>Amount Paid:</strong> ₹${escapeHtml(formatMoneyINR(amountPaid))}</li>`,
    `<li><strong>Payment Mode:</strong> ${escapeHtml(paymentMode)}</li>`,
    `<li><strong>Remaining Balance:</strong> ₹${escapeHtml(formatMoneyINR(remainingDue))}</li>`,
  ]
    .filter(Boolean)
    .join('');

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>Thank you! Your fee payment of <strong>₹${escapeHtml(formatMoneyINR(amountPaid))}</strong> has been recorded successfully.</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsRows}</ul>
    <p>${escapeHtml(statusLine)}</p>
    <p style="margin-top:20px;">Warm regards,<br /><strong>${escapeHtml(process.env.BREVO_SENDER_NAME || 'EduPulse Accounts Desk')}</strong></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'Fee Payment Confirmation',
      bodyHtml,
    }),
    emailType: 'fee_payment_receipt',
    relatedEntityType: 'student',
    relatedEntityId: studentId || studentIdCode || receiptNo,
  });
}

export async function sendStudentFeeReversalEmail({
  toEmail,
  studentName,
  studentIdCode,
  receiptNo,
  reversedAmount = 0,
  remainingDue = 0,
  reason = '',
  course = '',
  studentId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid student email provided' };
  }

  const safeName = studentName || 'Student';
  const subject = `Fee Payment Adjustment Notice (${receiptNo}) — EduPulse Academy`;
  const textContent = [
    `Dear ${safeName},`,
    '',
    `A fee payment adjustment of ₹${formatMoneyINR(Math.abs(reversedAmount))} has been recorded on your account${course ? ` (${course})` : ''}.`,
    `Reference Receipt: ${receiptNo}`,
    studentIdCode ? `Student ID: ${studentIdCode}` : null,
    reason ? `Reason: ${reason}` : null,
    `Updated Remaining Balance: ₹${formatMoneyINR(remainingDue)}`,
    '',
    `Please contact the accounts desk if you have any questions.`,
  ]
    .filter((line) => line !== null)
    .join('\n');

  const detailsRows = [
    `<li><strong>Reference Receipt:</strong> ${escapeHtml(receiptNo)}</li>`,
    studentIdCode ? `<li><strong>Student ID:</strong> ${escapeHtml(studentIdCode)}</li>` : '',
    course ? `<li><strong>Course:</strong> ${escapeHtml(course)}</li>` : '',
    `<li><strong>Adjusted Amount:</strong> ₹${escapeHtml(formatMoneyINR(Math.abs(reversedAmount)))}</li>`,
    `<li><strong>Updated Remaining Balance:</strong> ₹${escapeHtml(formatMoneyINR(remainingDue))}</li>`,
    reason ? `<li><strong>Remarks:</strong> ${escapeHtml(reason)}</li>` : '',
  ]
    .filter(Boolean)
    .join('');

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>This is to inform you that a fee payment adjustment has been processed on your student account.</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsRows}</ul>
    <p>If you have any questions regarding this adjustment, please reach out to the accounts team.</p>
    <p style="margin-top:20px;">Warm regards,<br /><strong>${escapeHtml(process.env.BREVO_SENDER_NAME || 'EduPulse Accounts Desk')}</strong></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'Fee Account Adjustment Notice',
      bodyHtml,
    }),
    emailType: 'fee_payment_reversal',
    relatedEntityType: 'student',
    relatedEntityId: studentId || studentIdCode || receiptNo,
  });
}

export async function sendStudentUpdateEmail({
  toEmail,
  studentName,
  studentIdCode = '',
  subject,
  heading = 'Student Account Update',
  introText,
  details = [], // array of { label, value }
  emailType = 'student_update',
  studentId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid student email provided' };
  }

  const safeName = studentName || 'Student';
  const cleanDetails = (details || []).filter((d) => d && d.label && d.value);
  const textContent = [
    `Dear ${safeName},`,
    '',
    introText,
    studentIdCode ? `Student ID: ${studentIdCode}` : null,
    ...cleanDetails.map((d) => `${d.label}: ${d.value}`),
    '',
    `Best regards,`,
    process.env.BREVO_SENDER_NAME || 'EduPulse Academic Desk',
  ]
    .filter((line) => line !== null)
    .join('\n');

  const listItems = [
    studentIdCode ? `<li><strong>Student ID:</strong> ${escapeHtml(studentIdCode)}</li>` : '',
    ...cleanDetails.map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`),
  ]
    .filter(Boolean)
    .join('');

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>${escapeHtml(introText)}</p>
    ${listItems ? `<ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${listItems}</ul>` : ''}
    <p style="margin-top:20px;">Warm regards,<br /><strong>${escapeHtml(process.env.BREVO_SENDER_NAME || 'EduPulse Academic Desk')}</strong></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({ subject, heading, bodyHtml }),
    emailType,
    relatedEntityType: 'student',
    relatedEntityId: studentId || studentIdCode,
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

export async function sendLeadCourseReminderEmail({
  eventKey,
  toEmail,
  leadName,
  priority = 'Warm',
  course = '',
  durationWeeks = null,
  feeAmount = null,
  courseDescription = '',
  counselor = '',
  leadId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid lead email provided' };
  }
  if (eventKey && (await hasSentEmailForEvent(eventKey))) {
    return { sent: false, skipped: true, reason: 'Course follow-up already sent for this eventKey' };
  }

  const safeName = leadName || 'Learner';
  const normPriority = String(priority || 'warm').trim().toLowerCase();
  const programLabel = course || 'your applied program';

  const subject =
    normPriority === 'hot'
      ? `Next Steps for Your ${programLabel} Application — EduPulse Academy`
      : normPriority === 'cold'
        ? `Still Interested in ${programLabel}? New Batch Updates — EduPulse Academy`
        : `Course & Batch Details for ${programLabel} — EduPulse Academy`;

  const heading =
    normPriority === 'hot'
      ? 'Course Application Follow-up'
      : normPriority === 'cold'
        ? 'Program Reconnect & Cohort Update'
        : 'Applied Course Information';

  const introLine =
    normPriority === 'hot'
      ? `Thank you again for applying for ${programLabel}. Seats in the upcoming batch are filling fast — we would love to help you book a live demo session and confirm your enrollment.`
      : normPriority === 'cold'
        ? `A couple of weeks ago you inquired about ${programLabel} at EduPulse Academy. We wanted to check in and share updates about upcoming batches and flexible learning schedules.`
        : `We are following up regarding your application for ${programLabel} at EduPulse Academy. Here is a quick summary of the program you applied for.`;

  const detailsRows = [
    `<li><strong>Applied Course:</strong> ${escapeHtml(programLabel)}</li>`,
    durationWeeks ? `<li><strong>Duration:</strong> ${escapeHtml(String(durationWeeks))} Weeks</li>` : '',
    Number(feeAmount) > 0 ? `<li><strong>Course Fee:</strong> ₹${escapeHtml(formatMoneyINR(feeAmount))}</li>` : '',
    counselor && counselor !== 'Unassigned'
      ? `<li><strong>Assigned Counselor:</strong> ${escapeHtml(counselor)}</li>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const textContent = [
    `Hi ${safeName},`,
    '',
    introLine,
    '',
    `Applied Course: ${programLabel}`,
    durationWeeks ? `Duration: ${durationWeeks} Weeks` : null,
    Number(feeAmount) > 0 ? `Course Fee: ₹${formatMoneyINR(feeAmount)}` : null,
    courseDescription ? `Overview: ${courseDescription}` : null,
    counselor && counselor !== 'Unassigned' ? `Counselor: ${counselor}` : null,
    '',
    `Reply to this email anytime if you would like the detailed syllabus or a 1-on-1 counseling call.`,
    '',
    `Warm regards,`,
    process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk',
  ]
    .filter((line) => line !== null)
    .join('\n');

  const bodyHtml = `
    <p>Hi <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>${escapeHtml(introLine)}</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsRows}</ul>
    ${courseDescription ? `<p style="font-size:13px;color:#475569;">${escapeHtml(courseDescription)}</p>` : ''}
    <p>Reply to this email anytime to receive the full curriculum brochure or schedule a counseling call.</p>
    <p style="margin-top:20px;">Warm regards,<br /><strong>${escapeHtml(process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk')}</strong></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({ subject, heading, bodyHtml }),
    emailType: `lead_course_followup_${normPriority}`,
    relatedEntityType: 'lead',
    relatedEntityId: leadId,
    eventKey,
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

export async function sendBatchAssignedTrainerEmail({
  toEmail,
  trainerName,
  batchName,
  batchCode = '',
  course = '',
  startDate = '',
  schedule = '',
  mode = '',
  batchId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid trainer email provided' };
  }

  const safeTrainer = trainerName || 'Trainer';
  const safeBatch = batchName || batchCode || 'New Batch';
  const subject = `New Batch Assigned: ${safeBatch}`;

  const textContent = [
    `Hello ${safeTrainer},`,
    '',
    `You have been assigned a new batch: ${safeBatch}.`,
    batchCode ? `Batch Code: ${batchCode}` : null,
    course ? `Course: ${course}` : null,
    startDate ? `Start Date: ${startDate}` : null,
    schedule ? `Schedule: ${schedule}` : null,
    mode ? `Mode: ${mode}` : null,
    '',
    'Please log in to EduPulse CRM to view your batch and student roster.',
  ]
    .filter(Boolean)
    .join('\n');

  const detailsRows = [
    batchCode ? `<li><strong>Batch Code:</strong> ${escapeHtml(batchCode)}</li>` : '',
    course ? `<li><strong>Course:</strong> ${escapeHtml(course)}</li>` : '',
    startDate ? `<li><strong>Start Date:</strong> ${escapeHtml(startDate)}</li>` : '',
    schedule ? `<li><strong>Schedule:</strong> ${escapeHtml(schedule)}</li>` : '',
    mode ? `<li><strong>Mode:</strong> ${escapeHtml(mode)}</li>` : '',
  ]
    .filter(Boolean)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeTrainer)}</strong>,</p>
    <p>You have been assigned a new batch in <strong>EduPulse CRM</strong>: <strong>${escapeHtml(safeBatch)}</strong>.</p>
    ${detailsRows ? `<ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsRows}</ul>` : ''}
    <p>Please log in to your Trainer portal to view the batch schedule and assigned students.</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeTrainer,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'New Batch Assigned',
      bodyHtml,
    }),
    emailType: 'batch_assigned',
    relatedEntityType: 'batch',
    relatedEntityId: batchId || batchCode || safeBatch,
  });
}

export async function sendDemoLifecycleEmail({
  kind = 'confirmation', // 'confirmation' | 'rescheduled' | 'cancelled' | 'reminder_24h' | 'reminder_1h'
  eventKey = null,
  toEmail,
  studentName = 'Student',
  demoCode = '',
  course = '',
  demoTopic = '',
  trainerName = '',
  demoDate = '',
  startTime = '',
  endTime = '',
  demoMode = 'Online',
  meetingLocation = '',
  classroom = '',
  branch = '',
  instructions = '',
  reason = '',
  demoId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid student email provided' };
  }
  if (eventKey && (await hasSentEmailForEvent(eventKey))) {
    return { sent: false, skipped: true, reason: 'Demo email already sent for this eventKey' };
  }

  const safeName = studentName || 'Student';
  const program = course || 'Demo Class';
  const codeTag = demoCode ? ` (${demoCode})` : '';
  const timeRange = endTime ? `${startTime} – ${endTime}` : startTime;

  const subjectMap = {
    confirmation: `Demo Class Confirmed${codeTag} — ${program}`,
    rescheduled: `Demo Class Rescheduled${codeTag} — ${program}`,
    cancelled: `Demo Class Cancelled${codeTag} — ${program}`,
    reminder_24h: `Reminder: Your Demo Class is Tomorrow${codeTag} — ${program}`,
    reminder_1h: `Reminder: Your Demo Class Starts in ~1 Hour${codeTag} — ${program}`,
  };
  const headingMap = {
    confirmation: 'Demo Class Confirmed',
    rescheduled: 'Demo Class Rescheduled',
    cancelled: 'Demo Class Cancelled',
    reminder_24h: '24-Hour Demo Reminder',
    reminder_1h: '1-Hour Demo Reminder',
  };
  const introMap = {
    confirmation: `Your demo session for ${program} has been scheduled! Here are your session details:`,
    rescheduled: `Your demo session for ${program} has been rescheduled. Please note the updated date and time below:`,
    cancelled: `We regret to inform you that your demo session for ${program}${demoDate ? ` scheduled on ${demoDate}` : ''} has been cancelled.${reason ? ` Reason: ${reason}` : ''}`,
    reminder_24h: `Friendly reminder that your demo class for ${program} is scheduled for tomorrow (${demoDate}).`,
    reminder_1h: `Your demo class for ${program} is starting shortly (${demoDate}${timeRange ? ` at ${timeRange}` : ''}).`,
  };

  const subject = subjectMap[kind] || subjectMap.confirmation;
  const heading = headingMap[kind] || headingMap.confirmation;
  const intro = introMap[kind] || introMap.confirmation;

  const detailLines = [
    demoCode ? `Demo ID: ${demoCode}` : null,
    `Course: ${program}`,
    demoTopic ? `Topic: ${demoTopic}` : null,
    trainerName ? `Trainer: ${trainerName}` : null,
    kind !== 'cancelled' && demoDate ? `Date: ${demoDate}` : null,
    kind !== 'cancelled' && timeRange ? `Time: ${timeRange}` : null,
    kind !== 'cancelled' && demoMode === 'Online' && meetingLocation ? `Meeting Link: ${meetingLocation}` : null,
    kind !== 'cancelled' && demoMode === 'Offline' && (classroom || branch)
      ? `Location: ${[classroom, branch].filter(Boolean).join(', ')}`
      : null,
    kind !== 'cancelled' && instructions ? `Instructions: ${instructions}` : null,
  ].filter(Boolean);

  const textContent = [
    `Dear ${safeName},`,
    '',
    intro,
    '',
    ...detailLines,
    '',
    'Warm regards,',
    process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk',
  ].join('\n');

  const detailsHtml = detailLines
    .map((line) => {
      const idx = line.indexOf(':');
      const k = line.slice(0, idx);
      const v = line.slice(idx + 1).trim();
      return `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`;
    })
    .join('');

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>${escapeHtml(intro)}</p>
    ${detailsHtml ? `<ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>` : ''}
    <p style="margin-top:20px;">Warm regards,<br /><strong>${escapeHtml(process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk')}</strong></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({ subject, heading, bodyHtml }),
    emailType: `demo_${kind}`,
    relatedEntityType: 'demo_class',
    relatedEntityId: demoId || demoCode,
    eventKey,
  });
}

export async function sendCourseAssignedTrainerEmail({
  toEmail,
  trainerName,
  courseName,
  courseCode = '',
  category = '',
  durationWeeks = '',
  courseId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid trainer email provided' };
  }

  const safeTrainer = trainerName || 'Trainer';
  const safeCourse = courseName || courseCode || 'New Course';
  const subject = `New Course Assigned: ${safeCourse}`;

  const textContent = [
    `Hello ${safeTrainer},`,
    '',
    `You have been assigned to teach a new course: ${safeCourse}.`,
    `Course Name: ${safeCourse}`,
    courseCode ? `Course Code: ${courseCode}` : null,
    category ? `Category: ${category}` : null,
    durationWeeks ? `Duration: ${durationWeeks} Weeks` : null,
    '',
    'Please log in to EduPulse CRM to view the course details.',
  ]
    .filter(Boolean)
    .join('\n');

  const detailsRows = [
    `<li><strong>Course Name:</strong> ${escapeHtml(safeCourse)}</li>`,
    courseCode ? `<li><strong>Course Code:</strong> ${escapeHtml(courseCode)}</li>` : '',
    category ? `<li><strong>Category:</strong> ${escapeHtml(category)}</li>` : '',
    durationWeeks ? `<li><strong>Duration:</strong> ${escapeHtml(String(durationWeeks))} Weeks</li>` : '',
  ]
    .filter(Boolean)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeTrainer)}</strong>,</p>
    <p>You have been assigned to a course in <strong>EduPulse CRM</strong>: <strong>${escapeHtml(safeCourse)}</strong>.</p>
    ${detailsRows ? `<ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsRows}</ul>` : ''}
    <p>Please log in to your Trainer portal to view your assigned course and batches.</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeTrainer,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'New Course Assigned',
      bodyHtml,
    }),
    emailType: 'course_assigned',
    relatedEntityType: 'course',
    relatedEntityId: courseId || courseCode || safeCourse,
  });
}

export async function sendBatchFullTrainerEmail({
  toEmail,
  trainerName,
  batchName,
  batchCode = '',
  course = '',
  enrolledCount = 0,
  maxCapacity = 0,
  batchId = null,
  eventKey = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid trainer email provided' };
  }

  const safeTrainer = trainerName || 'Trainer';
  const safeBatch = batchName || batchCode || 'Batch';
  const subject = `Batch Seats Full: ${safeBatch}`;

  const textContent = [
    `Hello ${safeTrainer},`,
    '',
    `All seats for your batch "${safeBatch}" are now full (${enrolledCount}/${maxCapacity}).`,
    batchCode ? `Batch Code: ${batchCode}` : null,
    course ? `Course: ${course}` : null,
    `Capacity: ${enrolledCount} / ${maxCapacity} students`,
    '',
    'Please log in to EduPulse CRM to view the updated batch roster.',
  ]
    .filter(Boolean)
    .join('\n');

  const detailsRows = [
    `<li><strong>Batch:</strong> ${escapeHtml(safeBatch)}</li>`,
    batchCode ? `<li><strong>Batch Code:</strong> ${escapeHtml(batchCode)}</li>` : '',
    course ? `<li><strong>Course:</strong> ${escapeHtml(course)}</li>` : '',
    `<li><strong>Seats Filled:</strong> ${escapeHtml(String(enrolledCount))} / ${escapeHtml(String(maxCapacity))}</li>`,
  ]
    .filter(Boolean)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeTrainer)}</strong>,</p>
    <p>All seats for your batch <strong>${escapeHtml(safeBatch)}</strong> are now full.</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsRows}</ul>
    <p>Please log in to your Trainer portal to view the complete student roster for this batch.</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeTrainer,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'Batch Seats Full',
      bodyHtml,
    }),
    emailType: 'batch_full',
    relatedEntityType: 'batch',
    relatedEntityId: batchId || batchCode || safeBatch,
    eventKey,
  });
}

export async function sendTrainerBatchAssignedEmail({
  toEmail,
  trainerName,
  batchName,
  batchCode = '',
  courseName = '',
  startDate = '',
  timing = '',
  workingDays = '',
  mode = '',
  room = '',
  batchId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid trainer email provided' };
  }

  const safeName = trainerName || 'Trainer';
  const subject = `New Batch Assigned: ${batchName}${batchCode ? ` (${batchCode})` : ''}`;
  const details = [
    { label: 'Batch', value: batchName },
    batchCode ? { label: 'Batch Code', value: batchCode } : null,
    courseName ? { label: 'Course', value: courseName } : null,
    startDate ? { label: 'Start Date', value: startDate } : null,
    timing ? { label: 'Timing', value: timing } : null,
    workingDays ? { label: 'Schedule Days', value: workingDays } : null,
    mode || room ? { label: 'Mode / Location', value: [mode, room].filter(Boolean).join(' - ') } : null,
  ].filter(Boolean);

  const textContent = [
    `Hello ${safeName},`,
    '',
    `You have been assigned to a new batch in EduPulse CRM: "${batchName}".`,
    ...details.map((d) => `${d.label}: ${d.value}`),
    '',
    'This batch now appears in your My Schedule calendar.',
  ].join('\n');

  const detailsHtml = details
    .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>You have been assigned to a new training batch in <strong>EduPulse CRM</strong>. The sessions are now visible in your <strong>My Schedule</strong> view.</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'New Batch Assignment',
      bodyHtml,
    }),
    emailType: 'trainer_batch_assigned',
    relatedEntityType: 'batch',
    relatedEntityId: batchId,
  });
}

export async function sendTrainerDemoScheduledEmail({
  toEmail,
  trainerName,
  leadName,
  interestedCourse = '',
  counselorName = '',
  demoDate = '',
  timeSlot = '',
  demoMode = 'Online',
  locationOrLink = '',
  interestLevel = 'Warm',
  demoId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid trainer email provided' };
  }

  const safeName = trainerName || 'Trainer';
  const subject = `Demo Class Scheduled: ${leadName}${interestedCourse ? ` - ${interestedCourse}` : ''}`;
  const details = [
    { label: 'Lead Name', value: leadName },
    interestedCourse ? { label: 'Interested Course', value: interestedCourse } : null,
    counselorName ? { label: 'Assigned Counsellor', value: counselorName } : null,
    demoDate ? { label: 'Demo Date', value: demoDate } : null,
    timeSlot ? { label: 'Time Slot', value: timeSlot } : null,
    locationOrLink ? { label: 'Location', value: locationOrLink } : null,
    interestLevel ? { label: 'Interest Level', value: interestLevel } : null,
  ].filter(Boolean);

  const textContent = [
    `Hello ${safeName},`,
    '',
    `A new demo class has been scheduled for you by ${counselorName || 'Admissions Desk'}.`,
    ...details.map((d) => `${d.label}: ${d.value}`),
  ].join('\n');

  const detailsHtml = details
    .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
    .join('');
  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>A new demo class has been scheduled for you.</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({ subject, heading: 'Demo Class Scheduled', bodyHtml }),
    emailType: 'trainer_demo_scheduled',
    relatedEntityType: 'demo',
    relatedEntityId: demoId,
  });
}

export async function sendLeadDemoScheduledEmail({
  toEmail,
  leadName,
  interestedCourse = '',
  trainerName = '',
  counselorName = '',
  demoDate = '',
  timeSlot = '',
  demoMode = 'Online',
  locationOrLink = '',
  demoId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid lead email provided' };
  }

  const safeName = leadName || 'Learner';
  const subject = `Your Demo Class is Confirmed${interestedCourse ? ` - ${interestedCourse}` : ''}`;
  const details = [
    interestedCourse ? { label: 'Course', value: interestedCourse } : null,
    trainerName ? { label: 'Faculty / Trainer', value: trainerName } : null,
    demoDate ? { label: 'Date', value: demoDate } : null,
    timeSlot ? { label: 'Time Slot', value: timeSlot } : null,
    locationOrLink ? { label: 'Location', value: locationOrLink } : null,
    counselorName ? { label: 'Counsellor', value: counselorName } : null,
  ].filter(Boolean);

  const textContent = [
    `Hi ${safeName},`,
    '',
    'Your live demo session at EduPulse Academy has been scheduled!',
    ...details.map((d) => `${d.label}: ${d.value}`),
  ].join('\n');
  const detailsHtml = details
    .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
    .join('');
  const bodyHtml = `
    <p>Hi <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>Your demo class at <strong>EduPulse Academy</strong> has been confirmed.</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({ subject, heading: 'Demo Class Confirmation', bodyHtml }),
    emailType: 'lead_demo_scheduled',
    relatedEntityType: 'demo',
    relatedEntityId: demoId,
  });
}

export async function sendStudentActivationEmail({
  toEmail,
  studentName,
  studentIdCode = '',
  admissionNo = '',
  course = '',
  activationUrl,
  expiresHours = 24,
  studentId = null,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'No valid student email provided' };
  }

  const safeName = studentName || 'Student';
  const subject = 'Activate Your EduPulse Student Portal Account';
  const details = [
    studentIdCode ? { label: 'Student ID', value: studentIdCode } : null,
    admissionNo ? { label: 'Admission No', value: admissionNo } : null,
    course ? { label: 'Course', value: course } : null,
    { label: 'Login Email', value: toEmail },
  ].filter(Boolean);

  const textContent = [
    `Hello ${safeName},`,
    '',
    'Your admission has been confirmed and your EduPulse Student Portal account is ready for activation.',
    ...details.map((d) => `${d.label}: ${d.value}`),
    '',
    `Activate your account and set your password using this secure single-use link (valid for ${expiresHours} hours):`,
    activationUrl,
    '',
    'If you did not expect this email, please contact the institute admissions desk.',
  ].join('\n');

  const detailsHtml = details
    .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeName)}</strong>,</p>
    <p>Congratulations on your admission! Your <strong>EduPulse Student Portal</strong> account has been created and is ready to activate.</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>
    <p style="margin:22px 0;">
      <a href="${escapeHtml(activationUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px;">
        Activate Account &amp; Set Password
      </a>
    </p>
    <p style="font-size:12px;color:#475569;">This activation link is single-use and expires in <strong>${Number(expiresHours)} hours</strong>.</p>
    <p style="font-size:12px;color:#64748b;">If the button does not work, copy and paste this link into your browser:<br/><span style="word-break:break-all;color:#4f46e5;">${escapeHtml(activationUrl)}</span></p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeName,
    subject,
    textContent,
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'Activate Your Student Account',
      bodyHtml,
    }),
    emailType: 'student_activation',
    relatedEntityType: 'student',
    relatedEntityId: studentId || studentIdCode || toEmail,
  });
}

/**
 * Notify Admin/Director via Brevo when a student submits a certificate request.
 */
export async function sendCertificateRequestAdminEmail({
  toEmail,
  toName = 'Administrator',
  studentName,
  studentCode,
  studentEmail,
  courseName,
  certificateType,
  remarks,
  requestId,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { ok: false, skipped: true, reason: 'Invalid admin email' };
  }

  const safeStudent = String(studentName || 'Student').trim();
  const safeCourse = String(courseName || 'Course').trim();
  const safeType = String(certificateType || 'Course Completion').trim();
  const subject = `New Certificate Request: ${safeStudent} (${safeCourse})`;

  const textLines = [
    `Hello ${toName},`,
    '',
    `${safeStudent}${studentCode ? ` (${studentCode})` : ''} has submitted a certificate request.`,
    `Course: ${safeCourse}`,
    `Certificate Type: ${safeType}`,
    studentEmail ? `Student Email: ${studentEmail}` : null,
    remarks ? `Remarks: ${remarks}` : null,
    '',
    'Please review and approve or reject this request in EduPulse CRM (Requests & Approvals -> Certificates).',
  ].filter(Boolean);

  const details = [
    { label: 'Student', value: `${safeStudent}${studentCode ? ` (${studentCode})` : ''}` },
    studentEmail ? { label: 'Email', value: studentEmail } : null,
    { label: 'Course', value: safeCourse },
    { label: 'Certificate Type', value: safeType },
    remarks ? { label: 'Student Remarks', value: remarks } : null,
  ].filter(Boolean);

  const detailsHtml = details
    .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(toName)}</strong>,</p>
    <p>A student has submitted a new certificate request for review:</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>
    <p style="font-size:13px;color:#475569;">Open <strong>Requests &amp; Approvals → Certificates</strong> in EduPulse CRM to approve or reject this request.</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName,
    subject,
    textContent: textLines.join('\n'),
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'New Certificate Request',
      bodyHtml,
    }),
    emailType: 'certificate_request_admin',
    relatedEntityType: 'certificate_request',
    relatedEntityId: requestId || safeStudent,
  });
}

/**
 * Notify Student via Brevo when their certificate request is approved or rejected.
 */
export async function sendCertificateStatusStudentEmail({
  toEmail,
  studentName,
  courseName,
  certificateType,
  status,
  certificateCode,
  issueDate,
  adminResponse,
  requestId,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { ok: false, skipped: true, reason: 'Invalid student email' };
  }

  const safeStudent = String(studentName || 'Student').trim();
  const safeCourse = String(courseName || 'Course').trim();
  const safeType = String(certificateType || 'Course Completion').trim();
  const isApproved = String(status || '').toLowerCase() === 'approved';
  const subject = isApproved
    ? `Certificate Issued: ${safeCourse} (${certificateCode || 'Approved'})`
    : `Certificate Request Update: ${safeCourse} (${status})`;

  const textLines = [
    `Hello ${safeStudent},`,
    '',
    isApproved
      ? `Great news! Your ${safeType} certificate request for "${safeCourse}" has been approved and issued.`
      : `Your ${safeType} certificate request for "${safeCourse}" has been ${status}.`,
    certificateCode ? `Certificate ID: ${certificateCode}` : null,
    issueDate ? `Issue Date: ${issueDate}` : null,
    adminResponse ? `Admin Remarks: ${adminResponse}` : null,
    '',
    isApproved
      ? 'You can view and download your certificate PDF anytime from the Certifications section in your EduPulse Student Portal.'
      : 'If you have questions, please reach out to administration via Requests & Responses in your Student Portal.',
  ].filter(Boolean);

  const details = [
    { label: 'Course', value: safeCourse },
    { label: 'Certificate Type', value: safeType },
    { label: 'Status', value: status },
    certificateCode ? { label: 'Certificate ID', value: certificateCode } : null,
    issueDate ? { label: 'Issue Date', value: issueDate } : null,
    adminResponse ? { label: 'Admin Response', value: adminResponse } : null,
  ].filter(Boolean);

  const detailsHtml = details
    .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeStudent)}</strong>,</p>
    <p>${
      isApproved
        ? `Great news! Your <strong>${escapeHtml(safeType)}</strong> certificate request for <strong>${escapeHtml(safeCourse)}</strong> has been <strong>Approved</strong> and issued.`
        : `Your <strong>${escapeHtml(safeType)}</strong> certificate request for <strong>${escapeHtml(safeCourse)}</strong> has been <strong>${escapeHtml(status)}</strong>.`
    }</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>
    <p style="font-size:13px;color:#475569;">${
      isApproved
        ? 'Log in to your <strong>EduPulse Student Portal → Certifications</strong> to view and download your certificate PDF.'
        : 'You can check the full request history inside <strong>EduPulse Student Portal → Certifications</strong>.'
    }</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeStudent,
    subject,
    textContent: textLines.join('\n'),
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: isApproved ? 'Certificate Approved & Issued' : 'Certificate Request Update',
      bodyHtml,
    }),
    emailType: 'certificate_status_student',
    relatedEntityType: 'certificate_request',
    relatedEntityId: requestId || certificateCode || toEmail,
  });
}

/**
 * Notify Admin/Director via Brevo when a student submits a support/academic request.
 */
export async function sendStudentRequestAdminEmail({
  toEmail,
  toName = 'Administrator',
  studentName,
  studentCode,
  studentEmail,
  requestCode,
  category,
  subject: reqSubject,
  description,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { ok: false, skipped: true, reason: 'Invalid admin email' };
  }

  const safeStudent = String(studentName || 'Student').trim();
  const safeCategory = String(category || 'General Query').trim();
  const safeSubject = String(reqSubject || 'Student Request').trim();
  const subject = `New Student Request [${requestCode}]: ${safeCategory} — ${safeStudent}`;

  const textLines = [
    `Hello ${toName},`,
    '',
    `${safeStudent}${studentCode ? ` (${studentCode})` : ''} has submitted a new request.`,
    `Request ID: ${requestCode}`,
    `Category: ${safeCategory}`,
    `Subject: ${safeSubject}`,
    studentEmail ? `Student Email: ${studentEmail}` : null,
    `Description: ${description}`,
    '',
    'Open Requests & Approvals -> Student Requests in EduPulse CRM to review and respond.',
  ].filter(Boolean);

  const details = [
    { label: 'Request ID', value: requestCode },
    { label: 'Student', value: `${safeStudent}${studentCode ? ` (${studentCode})` : ''}` },
    studentEmail ? { label: 'Email', value: studentEmail } : null,
    { label: 'Category', value: safeCategory },
    { label: 'Subject', value: safeSubject },
  ].filter(Boolean);

  const detailsHtml = details
    .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(toName)}</strong>,</p>
    <p>A student has submitted a new request requiring attention:</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>
    <p style="background:#f8fafc;border-left:3px solid #4f46e5;padding:10px 14px;border-radius:4px;font-size:13px;color:#334155;">${escapeHtml(description)}</p>
    <p style="font-size:13px;color:#475569;">Review and update this request in <strong>Requests &amp; Approvals → Student Requests</strong>.</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName,
    subject,
    textContent: textLines.join('\n'),
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: 'New Student Request Submitted',
      bodyHtml,
    }),
    emailType: 'student_request_admin',
    relatedEntityType: 'student_request',
    relatedEntityId: requestCode || safeStudent,
  });
}

/**
 * Notify Student via Brevo when their request status is updated by Admin.
 */
export async function sendStudentRequestStatusEmail({
  toEmail,
  studentName,
  requestCode,
  category,
  subject: reqSubject,
  status,
  adminResponse,
  adminRemarks,
  resolutionDate,
}) {
  if (!isDeliverableEmail(toEmail)) {
    return { ok: false, skipped: true, reason: 'Invalid student email' };
  }

  const safeStudent = String(studentName || 'Student').trim();
  const safeCategory = String(category || 'Request').trim();
  const subject = `Request ${status} [${requestCode}]: ${reqSubject || safeCategory}`;

  const textLines = [
    `Hello ${safeStudent},`,
    '',
    `Your request ${requestCode} (${safeCategory} — ${reqSubject}) has been updated to: ${status}.`,
    adminResponse ? `Admin Response: ${adminResponse}` : null,
    adminRemarks ? `Remarks: ${adminRemarks}` : null,
    resolutionDate ? `Resolution Date: ${resolutionDate}` : null,
    '',
    'Log in to EduPulse Student Portal -> Requests & Responses to view full details.',
  ].filter(Boolean);

  const details = [
    { label: 'Request ID', value: requestCode },
    { label: 'Category', value: safeCategory },
    { label: 'Subject', value: reqSubject || safeCategory },
    { label: 'Status', value: status },
    adminResponse ? { label: 'Admin Response', value: adminResponse } : null,
    adminRemarks ? { label: 'Remarks', value: adminRemarks } : null,
    resolutionDate ? { label: 'Resolution Date', value: resolutionDate } : null,
  ].filter(Boolean);

  const detailsHtml = details
    .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
    .join('');

  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(safeStudent)}</strong>,</p>
    <p>There is an update on your submitted request <strong>${escapeHtml(requestCode)}</strong>:</p>
    <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 20px;margin:16px 0;list-style:none;">${detailsHtml}</ul>
    <p style="font-size:13px;color:#475569;">Open <strong>EduPulse Student Portal → Requests &amp; Responses</strong> to view the full status timeline.</p>
  `;

  return sendBrevoEmail({
    toEmail,
    toName: safeStudent,
    subject,
    textContent: textLines.join('\n'),
    htmlContent: wrapBrandedEmailHtml({
      subject,
      heading: `Request Status: ${status}`,
      bodyHtml,
    }),
    emailType: 'student_request_status',
    relatedEntityType: 'student_request',
    relatedEntityId: requestCode || toEmail,
  });
}

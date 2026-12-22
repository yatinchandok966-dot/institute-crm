import express from 'express';
import { z } from 'zod';
import { pool, withDbContext } from '../db.js';
import { validateBody } from '../middleware/validate.js';
import { recordAudit } from '../utils/audit.js';
import { createNotification } from '../notificationHelper.js';
import {
  escapeHtml,
  isBrevoConfigured,
  isDeliverableEmail,
  isValidEmail,
  sendBrevoEmail,
  wrapBrandedEmailHtml,
} from '../services/emailService.js';
import { ensureEmailTables } from '../utils/emailTables.js';
import { isImapConfigured, syncImapInbox } from '../services/imapSyncService.js';

const emailCampaignsRouter = express.Router();

const templateSchema = z.object({
  name: z.string().trim().min(2, 'Template name is required').max(150),
  category: z.string().trim().min(1).max(60).default('Marketing'),
  subject: z.string().trim().min(2, 'Subject is required').max(255),
  body: z.string().trim().min(2, 'Email body is required').max(15000),
});

const recipientSchema = z.object({
  email: z.string().trim().min(3, 'Valid email required').max(150),
  name: z.string().nullish().transform((v) => String(v || '').trim().slice(0, 150)),
  course: z.string().nullish().transform((v) => String(v || '').trim().slice(0, 150)),
  counselor: z.string().nullish().transform((v) => String(v || '').trim().slice(0, 120) || 'Admissions Desk'),
  priority: z.string().nullish().transform((v) => String(v || '').trim().slice(0, 30)),
  entityType: z.string().nullish().transform((v) => (v ? String(v).trim().slice(0, 50) : null)),
  entityId: z.union([z.string(), z.number()]).nullish().transform((v) => (v != null ? v : null)),
});

const sendCampaignSchema = z.object({
  mode: z.enum(['individual', 'bulk']).default('individual'),
  campaignName: z.string().nullish().transform((v) => String(v || '').trim().slice(0, 180)),
  audienceType: z.string().nullish().transform((v) => String(v || '').trim().slice(0, 50) || 'custom'),
  templateId: z
    .union([z.number(), z.string()])
    .nullish()
    .transform((v) => {
      const n = Number(v);
      return Number.isInteger(n) && n > 0 ? n : null;
    }),
  subject: z.string().trim().min(2, 'Subject is required').max(255),
  body: z.string().trim().min(2, 'Body is required').max(15000),
  recipients: z.array(recipientSchema).min(1, 'At least one recipient is required').max(200),
});

export const DEFAULT_CRM_EMAIL_TEMPLATES = [
  {
    name: 'Demo Invitation',
    category: 'Demo Class Booking',
    subject: 'Free Live Demo Class Invitation — {{course}}',
    body: `Hi {{name}},\n\nThank you for inquiring about {{course}} at EduPulse Academy! We would love to invite you for a complimentary live demo session with our faculty.\n\nPlease reply with your preferred time slot (Morning / Evening) so we can reserve your seat.\n\nWarm regards,\n{{counselor}}\nEduPulse Academy`,
  },
  {
    name: 'Syllabus & Fee',
    category: 'Fee & Scholarship',
    subject: 'Course Syllabus & Fee Structure — {{course}}',
    body: `Dear {{name}},\n\nAs discussed, here is the complete overview for {{course}}:\n• Duration & Live Hands-on Projects\n• Flexible Installment & Scholarship Options\n• Dedicated Placement Assistance\n\nLet us know if you would like a quick callback to clarify batch timings.\n\nBest regards,\n{{counselor}}\nEduPulse Academy`,
  },
  {
    name: 'Quick Follow-up',
    category: 'Follow-up / General',
    subject: 'Following up on your {{course}} Inquiry',
    body: `Hi {{name}},\n\nJust checking in regarding your interest in {{course}}. New batch seats are filling up fast this week.\n\nFeel free to reply to this email or message us on WhatsApp for any questions.\n\nRegards,\n{{counselor}}\nEduPulse Academy`,
  },
  {
    name: 'Admission Steps',
    category: 'Admission Process',
    subject: 'Next Steps for Admission — {{course}}',
    body: `Dear {{name}},\n\nWe are excited to welcome you to {{course}}! To confirm your admission and lock in your batch slot, please share your confirmation so we can generate your official enrollment & student ID.\n\nWarm regards,\n{{counselor}}\nEduPulse Academy`,
  },
];

let defaultTemplatesSeeded = false;

async function ensureDefaultTemplatesSeeded(client) {
  if (defaultTemplatesSeeded) return;
  try {
    const existingRes = await client.query('SELECT LOWER(name) AS lname FROM email_templates');
    const existingNames = new Set(existingRes.rows.map((r) => String(r.lname || '').trim()));
    for (const tpl of DEFAULT_CRM_EMAIL_TEMPLATES) {
      if (!existingNames.has(tpl.name.toLowerCase())) {
        await client.query(
          `INSERT INTO email_templates (name, category, subject, body, created_by)
           VALUES ($1, $2, $3, $4, NULL)`,
          [tpl.name, tpl.category, tpl.subject, tpl.body]
        );
      }
    }
    defaultTemplatesSeeded = true;
  } catch (err) {
    console.warn('Default email template seed warning:', err.message);
  }
}

export function interpolatePlaceholders(text, recipient) {
  const safeName = recipient?.name || 'Student';
  const safeCourse = recipient?.course || 'our programs';
  const safeCounselor = recipient?.counselor || 'Admissions Desk';
  const safePriority = recipient?.priority || 'Warm';
  return String(text || '')
    .replace(/\{\{\s*name\s*\}\}/gi, safeName)
    .replace(/\{\{\s*course\s*\}\}/gi, safeCourse)
    .replace(/\{\{\s*counselor\s*\}\}/gi, safeCounselor)
    .replace(/\{\{\s*priority\s*\}\}/gi, safePriority);
}

emailCampaignsRouter.get('/status', (req, res) => {
  res.json({
    success: true,
    configured: isBrevoConfigured(),
    provider: 'brevo',
    senderEmail: process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM_EMAIL || null,
    senderName: process.env.BREVO_SENDER_NAME || 'EduPulse Academy',
  });
});

emailCampaignsRouter.get('/templates', async (req, res) => {
  try {
    await ensureEmailTables().catch(() => false);
    const result = await withDbContext(req.user, async (client) => {
      await ensureDefaultTemplatesSeeded(client);
      return client.query(
        `SELECT id, name, category, subject, body, created_by, created_at, updated_at
         FROM email_templates
         ORDER BY updated_at DESC, id DESC`
      );
    });
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('Load email templates error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to load email templates' });
  }
});

emailCampaignsRouter.post('/templates', validateBody(templateSchema), async (req, res) => {
  try {
    const { name, category, subject, body } = req.validatedBody;
    const result = await withDbContext(req.user, (client) =>
      client.query(
        `INSERT INTO email_templates (name, category, subject, body, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [name, category, subject, body, req.user?.id || null]
      )
    );
    await recordAudit(pool, {
      actor: req.user,
      action: 'email_template_created',
      entityType: 'email_templates',
      entityId: result.rows[0]?.id,
      changes: { name, category },
      req,
    });
    res.status(201).json({ success: true, template: result.rows[0] });
  } catch (err) {
    console.error('Create email template error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to create template' });
  }
});

emailCampaignsRouter.put('/templates/:id', validateBody(templateSchema), async (req, res) => {
  try {
    const templateId = parseInt(req.params.id, 10);
    if (!Number.isInteger(templateId) || templateId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid template ID' });
    }
    const { name, category, subject, body } = req.validatedBody;
    const result = await withDbContext(req.user, (client) =>
      client.query(
        `UPDATE email_templates
         SET name = $1, category = $2, subject = $3, body = $4, updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [name, category, subject, body, templateId]
      )
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Template not found' });
    }
    res.json({ success: true, template: result.rows[0] });
  } catch (err) {
    console.error('Update email template error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to update template' });
  }
});

emailCampaignsRouter.delete('/templates/:id', async (req, res) => {
  try {
    const templateId = parseInt(req.params.id, 10);
    if (!Number.isInteger(templateId) || templateId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid template ID' });
    }
    const result = await withDbContext(req.user, (client) =>
      client.query('DELETE FROM email_templates WHERE id = $1 RETURNING id', [templateId])
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Template not found' });
    }
    await recordAudit(pool, {
      actor: req.user,
      action: 'email_template_deleted',
      entityType: 'email_templates',
      entityId: templateId,
      req,
    });
    res.json({ success: true });
  } catch (err) {
    console.error('Delete email template error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to delete template' });
  }
});

emailCampaignsRouter.get('/campaigns', async (req, res) => {
  try {
    await ensureEmailTables().catch(() => false);
    const [campaignsRes, historyRes] = await withDbContext(req.user, (client) =>
      Promise.all([
        client.query(
          `SELECT c.*, u.name AS created_by_name
           FROM email_campaigns c
           LEFT JOIN crm_users u ON c.created_by = u.id
           ORDER BY c.created_at DESC, c.id DESC
           LIMIT 50`
        ),
        client.query(
          `SELECT id, email_type, recipient_email, recipient_name, subject, status, provider, message_id, error_details, created_at
           FROM email_history
           ORDER BY created_at DESC, id DESC
           LIMIT 100`
        ),
      ])
    );
    res.json({
      success: true,
      campaigns: campaignsRes.rows,
      history: historyRes.rows,
    });
  } catch (err) {
    console.error('Load email campaigns error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to load email campaigns' });
  }
});

emailCampaignsRouter.post('/send', validateBody(sendCampaignSchema), async (req, res) => {
  try {
    await ensureEmailTables().catch(() => false);
    const { mode, campaignName, audienceType, templateId, subject, body, recipients } = req.validatedBody;

    // Deduplicate deliverable recipients by lowercase email
    const uniqueMap = new Map();
    const invalidRecipients = [];
    for (const r of recipients) {
      const clean = String(r.email || '').trim().toLowerCase();
      if (!isDeliverableEmail(clean)) {
        invalidRecipients.push({
          email: clean || '(empty)',
          name: r.name || '',
          sent: false,
          skipped: true,
          messageId: null,
          error: 'Invalid or placeholder email address skipped',
        });
        continue;
      }
      if (!uniqueMap.has(clean)) {
        uniqueMap.set(clean, { ...r, email: clean });
      }
    }
    const dedupedRecipients = Array.from(uniqueMap.values());
    if (dedupedRecipients.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid deliverable recipient email addresses found' });
    }

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    const results = [];

    // Send in batches of 5 concurrently via Brevo
    const CHUNK_SIZE = 5;
    for (let i = 0; i < dedupedRecipients.length; i += CHUNK_SIZE) {
      const chunk = dedupedRecipients.slice(i, i + CHUNK_SIZE);
      const chunkRes = await Promise.all(
        chunk.map(async (recipient) => {
          const personalizedSubject = interpolatePlaceholders(subject, recipient).slice(0, 255);
          const personalizedText = interpolatePlaceholders(body, recipient);
          const bodyHtml = `<p>${escapeHtml(personalizedText).replace(/\r?\n/g, '<br />')}</p>`;
          const htmlContent = wrapBrandedEmailHtml({
            subject: personalizedSubject,
            heading: process.env.BREVO_SENDER_NAME || 'EduPulse Academy',
            bodyHtml,
          });

          const delivery = await sendBrevoEmail({
            toEmail: recipient.email,
            toName: recipient.name || recipient.email,
            subject: personalizedSubject,
            textContent: personalizedText,
            htmlContent,
            emailType: mode === 'bulk' ? 'campaign' : 'individual',
            relatedEntityType: recipient.entityType || null,
            relatedEntityId: recipient.entityId != null ? String(recipient.entityId) : null,
          });

          if (delivery.sent) sentCount += 1;
          else if (delivery.skipped || !delivery.configured) skippedCount += 1;
          else failedCount += 1;

          return {
            email: recipient.email,
            name: recipient.name,
            sent: Boolean(delivery.sent),
            skipped: Boolean(delivery.skipped || !delivery.configured),
            messageId: delivery.messageId || null,
            error: delivery.error || null,
          };
        })
      );
      results.push(...chunkRes);
    }

    const finalCampaignName =
      campaignName ||
      (mode === 'bulk'
        ? `Bulk Campaign (${dedupedRecipients.length} recipients)`
        : `Direct Email to ${dedupedRecipients[0].name || dedupedRecipients[0].email}`);

    const campaignStatus =
      sentCount === dedupedRecipients.length
        ? 'completed'
        : sentCount > 0
          ? 'partial'
          : isBrevoConfigured()
            ? 'failed'
            : 'not_configured';

    let savedCampaign = {
      campaign_name: finalCampaignName,
      template_id: templateId || null,
      subject,
      audience_type: audienceType || mode,
      total_recipients: dedupedRecipients.length,
      sent_count: sentCount,
      failed_count: failedCount + skippedCount,
      status: campaignStatus,
    };

    try {
      const campaignRes = await withDbContext(req.user, (client) =>
        client.query(
          `INSERT INTO email_campaigns (
             campaign_name, template_id, subject, audience_type,
             total_recipients, sent_count, failed_count, status, created_by
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING *`,
          [
            finalCampaignName,
            templateId || null,
            subject,
            audienceType || mode,
            dedupedRecipients.length,
            sentCount,
            failedCount + skippedCount,
            campaignStatus,
            req.user?.id || null,
          ]
        )
      );
      if (campaignRes.rows[0]) savedCampaign = campaignRes.rows[0];
    } catch (insertErr) {
      console.warn('Email campaign log warning:', insertErr.message);
    }

    await recordAudit(pool, {
      actor: req.user,
      action: mode === 'bulk' ? 'email_campaign_sent' : 'individual_email_sent',
      entityType: 'email_campaigns',
      entityId: savedCampaign?.id || null,
      changes: {
        mode,
        totalRecipients: dedupedRecipients.length,
        sentCount,
        failedCount,
        skippedCount,
      },
      req,
    });

    res.status(200).json({
      success: true,
      configured: isBrevoConfigured(),
      campaign: savedCampaign,
      sentCount,
      failedCount,
      skippedCount,
      results: [...results, ...invalidRecipients],
    });
  } catch (err) {
    console.error('Send email campaign error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to send email campaign' });
  }
});

// ================= INBOUND EMAILS & REPLIES (Students, Trainers, Leads) =================

function extractEmailAddress(val) {
  if (!val) return { email: '', name: '' };
  if (typeof val === 'object') {
    return {
      email: String(val.Address || val.address || val.email || '').trim().toLowerCase(),
      name: String(val.Name || val.name || '').trim(),
    };
  }
  const str = String(val).trim();
  const match = str.match(/^(.*?)\s*<([^<>]+@[^<>]+)>$/);
  if (match) {
    return {
      name: match[1].replace(/^["']|["']$/g, '').trim(),
      email: match[2].trim().toLowerCase(),
    };
  }
  return { email: str.toLowerCase(), name: '' };
}

async function resolveInboundSenderIdentity(senderEmail) {
  const clean = String(senderEmail || '').trim().toLowerCase();
  if (!clean) return { role: 'unknown', entityType: null, entityId: null, displayName: '' };

  const trainerRes = await pool
    .query('SELECT id, name FROM trainers WHERE LOWER(TRIM(email)) = $1 AND deleted_at IS NULL LIMIT 1', [clean])
    .catch(() => ({ rows: [] }));
  if (trainerRes.rows[0]) {
    return {
      role: 'trainer',
      entityType: 'trainer',
      entityId: String(trainerRes.rows[0].id),
      displayName: trainerRes.rows[0].name || '',
    };
  }

  const studentRes = await pool
    .query(
      `SELECT id, TRIM(CONCAT_WS(' ', first_name, last_name)) AS full_name
       FROM students
       WHERE LOWER(TRIM(email)) = $1 AND deleted_at IS NULL
       LIMIT 1`,
      [clean]
    )
    .catch(() => ({ rows: [] }));
  if (studentRes.rows[0]) {
    return {
      role: 'student',
      entityType: 'student',
      entityId: String(studentRes.rows[0].id),
      displayName: studentRes.rows[0].full_name || '',
    };
  }

  const leadRes = await pool
    .query('SELECT id, full_name FROM leads WHERE LOWER(TRIM(email)) = $1 AND deleted_at IS NULL LIMIT 1', [clean])
    .catch(() => ({ rows: [] }));
  if (leadRes.rows[0]) {
    return {
      role: 'lead',
      entityType: 'lead',
      entityId: String(leadRes.rows[0].id),
      displayName: leadRes.rows[0].full_name || '',
    };
  }

  return { role: 'unknown', entityType: null, entityId: null, displayName: '' };
}

export async function processBrevoInboundPayload(payload) {
  await ensureEmailTables();
  const items = Array.isArray(payload?.items)
    ? payload.items
    : Array.isArray(payload)
      ? payload
      : payload && typeof payload === 'object'
        ? [payload]
        : [];

  const saved = [];
  for (const item of items) {
    const fromParsed = extractEmailAddress(item.From || item.from || item.sender || item.senderEmail);
    if (!isValidEmail(fromParsed.email)) continue;

    const toParsed = extractEmailAddress(
      Array.isArray(item.To) ? item.To[0] : item.To || item.to || item.recipientEmail || process.env.BREVO_SENDER_EMAIL
    );
    const subject = String(item.Subject || item.subject || '(No Subject)').trim().slice(0, 255);
    const bodyText = String(
      item.ExtractedMarkdownMessage ||
        item.RawTextBody ||
        item.TextBody ||
        item.text ||
        item.bodyText ||
        ''
    ).trim();
    const bodyHtml = String(item.RawHtmlBody || item.HtmlBody || item.html || item.bodyHtml || '').trim();
    const messageId = String(item.MessageId || item.messageId || '').trim().slice(0, 255) || null;
    if (messageId) {
      const existing = await pool
        .query('SELECT 1 FROM inbound_emails WHERE message_id = $1 LIMIT 1', [messageId])
        .catch(() => ({ rows: [] }));
      if (existing.rows.length > 0) continue;
    }
    const inReplyTo = String(item.InReplyTo || item.inReplyTo || item.Headers?.['In-Reply-To'] || '').trim().slice(0, 255) || null;

    const identity = await resolveInboundSenderIdentity(fromParsed.email);
    const finalName = fromParsed.name || identity.displayName || fromParsed.email;

    const safeRawPayload = {
      from: fromParsed.email,
      to: toParsed.email || '',
      subject,
      messageId,
      inReplyTo,
      textPreview: bodyText.slice(0, 2000),
    };

    const ins = await pool.query(
      `INSERT INTO inbound_emails (
         sender_email, sender_name, sender_role, recipient_email, subject,
         body_text, body_html, in_reply_to, message_id,
         related_entity_type, related_entity_id, raw_payload
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
       RETURNING *`,
      [
        fromParsed.email.slice(0, 150),
        finalName.slice(0, 150),
        identity.role,
        (toParsed.email || '').slice(0, 150),
        subject,
        bodyText,
        bodyHtml,
        inReplyTo,
        messageId,
        identity.entityType,
        identity.entityId,
        JSON.stringify(safeRawPayload),
      ]
    );
    const row = ins.rows[0];
    saved.push(row);

    const roleLabel =
      identity.role === 'student'
        ? 'Student'
        : identity.role === 'trainer'
          ? 'Trainer'
          : identity.role === 'lead'
            ? 'Lead'
            : 'Contact';

    await createNotification({
      type: 'email_reply',
      title: `Email Reply from ${roleLabel}: ${finalName}`,
      description: `${subject}${bodyText ? ` — ${bodyText.slice(0, 120)}` : ''}`,
      category: 'Email Inbox',
      related_id: row.id,
      entity_type: 'inbound_email',
      event_key: `inbound_email:${row.id}`,
      metadata: {
        inboundEmailId: row.id,
        senderEmail: fromParsed.email,
        senderRole: identity.role,
        targetRoles: ['superadmin', 'director', 'admin', 'counselor'],
      },
    }).catch(() => null);
  }
  return saved;
}

emailCampaignsRouter.get('/inbox', async (req, res) => {
  try {
    await ensureEmailTables().catch(() => false);
    const roleFilter = String(req.query.role || 'all').trim().toLowerCase();
    const params = [];
    let whereSql = '';
    if (['student', 'trainer', 'lead'].includes(roleFilter)) {
      params.push(roleFilter);
      whereSql = 'WHERE sender_role = $1';
    }

    const [messagesRes, unreadRes] = await withDbContext(req.user, (client) =>
      Promise.all([
        client.query(
          `SELECT id, sender_email, sender_name, sender_role, recipient_email, subject,
                  body_text, body_html, in_reply_to, message_id,
                  related_entity_type, related_entity_id, is_read, received_at
           FROM inbound_emails
           ${whereSql}
           ORDER BY received_at DESC, id DESC
           LIMIT 100`,
          params
        ),
        client.query(`SELECT COUNT(*)::int AS cnt FROM inbound_emails WHERE is_read = FALSE`),
      ])
    );

    return res.json({
      success: true,
      messages: messagesRes.rows,
      unreadCount: Number(unreadRes.rows[0]?.cnt || 0),
      imapConfigured: isImapConfigured(),
    });
  } catch (err) {
    console.error('Load email inbox error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load email inbox' });
  }
});

emailCampaignsRouter.put('/inbox/:id/read', async (req, res) => {
  try {
    await ensureEmailTables().catch(() => false);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid message ID' });
    }
    const upd = await withDbContext(req.user, (client) =>
      client.query(
        `UPDATE inbound_emails SET is_read = TRUE WHERE id = $1 RETURNING id, is_read`,
        [id]
      )
    );
    if (!upd.rows[0]) {
      return res.status(404).json({ success: false, error: 'Message not found' });
    }
    return res.json({ success: true, message: upd.rows[0] });
  } catch (err) {
    console.error('Mark inbound email read error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update message' });
  }
});

const replyInboxSchema = z.object({
  inboundId: z.coerce.number().int().positive().optional().nullable(),
  toEmail: z.string().trim().email('Valid recipient email required'),
  toName: z.string().trim().max(150).optional().default(''),
  subject: z.string().trim().min(1, 'Subject is required').max(255),
  body: z.string().trim().min(1, 'Reply message is required').max(15000),
});

emailCampaignsRouter.post('/inbox/reply', validateBody(replyInboxSchema), async (req, res) => {
  try {
    await ensureEmailTables().catch(() => false);
    const { inboundId, toEmail, toName, subject, body } = req.validatedBody;
    if (!isDeliverableEmail(toEmail)) {
      return res.status(400).json({ success: false, error: 'Recipient email is not deliverable' });
    }

    const htmlBody = `<div style="white-space:pre-line;">${escapeHtml(body)}</div>`;
    const sendRes = await sendBrevoEmail({
      toEmail,
      toName: toName || toEmail,
      subject,
      textContent: body,
      htmlContent: wrapBrandedEmailHtml({
        subject,
        heading: 'Reply from EduPulse CRM',
        bodyHtml: htmlBody,
      }),
      emailType: 'inbox_reply',
      relatedEntityType: 'inbound_email',
      relatedEntityId: inboundId || null,
    });

    if (inboundId) {
      await pool
        .query('UPDATE inbound_emails SET is_read = TRUE WHERE id = $1', [inboundId])
        .catch(() => null);
    }

    return res.json({
      success: Boolean(sendRes?.sent),
      messageId: sendRes?.messageId || null,
      error: sendRes?.error || null,
    });
  } catch (err) {
    console.error('Reply to inbound email error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to send reply' });
  }
});

emailCampaignsRouter.post('/inbox/sync', async (req, res) => {
  try {
    const result = await syncImapInbox({ limit: 30 });
    return res.status(result.configured ? 200 : 400).json(result);
  } catch (err) {
    console.error('Sync IMAP inbox error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to sync inbox' });
  }
});

export const brevoInboundWebhookRouter = express.Router();

brevoInboundWebhookRouter.post('/inbound', async (req, res) => {
  try {
    const expectedSecret = String(process.env.BREVO_INBOUND_SECRET || '').trim();
    if (expectedSecret) {
      const provided = String(req.headers['x-brevo-secret'] || req.query.secret || '').trim();
      if (provided !== expectedSecret) {
        return res.status(401).json({ success: false, error: 'Invalid webhook secret' });
      }
    }
    const saved = await processBrevoInboundPayload(req.body);
    return res.status(200).json({ success: true, received: saved.length });
  } catch (err) {
    console.error('Brevo inbound webhook error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to process inbound email' });
  }
});

export default emailCampaignsRouter;

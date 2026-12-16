import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireRole, requireCsrf } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { encryptSecret, decryptSecret } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';
import { ensureSocialTables } from '../utils/socialTables.js';
import { ensureTimelineTables } from '../utils/timelineTables.js';
import { createNotification, isValidEmployeeAssignee } from '../notificationHelper.js';
import { sendLeadAcknowledgementEmail } from '../services/emailService.js';

const socialAdminRouter = express.Router();
const socialWebhookRouter = express.Router();

const PLATFORM_ORDER = { whatsapp: 1, facebook: 2, instagram: 3 };
const PLATFORM_LABELS = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  instagram: 'Instagram',
};

const platformParamSchema = z.object({
  platform: z.enum(['whatsapp', 'facebook', 'instagram']),
});

const updateIntegrationSchema = z.object({
  displayName: z.string().trim().min(2).max(100).optional(),
  enabled: z.boolean().optional(),
  accountName: z.string().trim().max(160).optional(),
  accountId: z.string().trim().max(120).optional(),
  businessId: z.string().trim().max(120).optional(),
  phoneOrHandle: z.string().trim().max(120).optional(),
  accessToken: z.string().trim().max(1000).optional(),
  webhookVerifyToken: z.string().trim().max(255).optional(),
  appSecret: z.string().trim().max(255).optional(),
  clearAccessToken: z.boolean().optional(),
  clearAppSecret: z.boolean().optional(),
  autoCreateLead: z.boolean().optional(),
  defaultCourse: z.string().trim().max(150).optional(),
  defaultAssignee: z.string().trim().max(120).optional(),
  defaultPriority: z.enum(['Hot', 'Warm', 'Cold']).optional(),
  syncMessagesToTimeline: z.boolean().optional(),
  settings: z.record(z.string(), z.boolean()).optional(),
});

const simulateLeadSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(25).optional(),
  email: z.string().trim().max(150).optional(),
  course: z.string().trim().max(150).optional(),
  message: z.string().trim().max(1000).optional(),
});

function serializeIntegration(row) {
  if (!row) return null;
  let verifyTokenPreview = '';
  if (row.webhook_verify_token_enc) {
    try {
      const plain = decryptSecret(row.webhook_verify_token_enc);
      if (plain.length > 8) {
        verifyTokenPreview = `${plain.slice(0, 6)}••••${plain.slice(-4)}`;
      } else {
        verifyTokenPreview = '••••••••';
      }
    } catch {
      verifyTokenPreview = '••••••••';
    }
  }

  return {
    id: row.id,
    platform: row.platform,
    displayName: row.display_name,
    enabled: Boolean(row.enabled),
    accountName: row.account_name || '',
    accountId: row.account_id || '',
    businessId: row.business_id || '',
    phoneOrHandle: row.phone_or_handle || '',
    hasAccessToken: Boolean(row.access_token_enc),
    hasWebhookVerifyToken: Boolean(row.webhook_verify_token_enc),
    webhookVerifyTokenPreview: verifyTokenPreview,
    hasAppSecret: Boolean(row.app_secret_enc),
    autoCreateLead: row.auto_create_lead !== false,
    defaultCourse: row.default_course || '',
    defaultAssignee: row.default_assignee || 'Admissions Desk',
    defaultPriority: row.default_priority || 'Warm',
    syncMessagesToTimeline: row.sync_messages_to_timeline !== false,
    settings: (row.settings_json && typeof row.settings_json === 'object') ? row.settings_json : {},
    connectionStatus: row.connection_status || 'Not Configured',
    lastTestedAt: row.last_tested_at ? new Date(row.last_tested_at).toISOString() : null,
    lastWebhookAt: row.last_webhook_at ? new Date(row.last_webhook_at).toISOString() : null,
    lastError: row.last_error || '',
    webhookPath: `/api/webhooks/social/${row.platform}`,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function serializeLog(row) {
  return {
    id: row.id,
    platform: row.platform,
    eventType: row.event_type,
    status: row.status,
    summary: row.summary,
    leadId: row.lead_id || null,
    payloadPreview: row.payload_preview || null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

async function addIntegrationLog({ platform, eventType, status = 'success', summary, leadId = null, payloadPreview = null }) {
  try {
    const res = await pool.query(
      `INSERT INTO social_integration_logs (platform, event_type, status, summary, lead_id, payload_preview)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING *`,
      [platform, eventType, status, summary, leadId, payloadPreview ? JSON.stringify(payloadPreview) : null]
    );
    return res.rows[0] ? serializeLog(res.rows[0]) : null;
  } catch (err) {
    console.warn('Social integration log warning:', err.message);
    return null;
  }
}

async function upsertSocialLeadAndMessage({
  platform,
  configRow,
  leadName,
  phone,
  email,
  course,
  messageText,
  subjectText,
}) {
  const sourceLabel = PLATFORM_LABELS[platform] || 'Social Media';
  const cleanName = String(leadName || `${sourceLabel} Lead`).trim().slice(0, 120);
  const rawPhone = String(phone || '').trim().slice(0, 25);
  const digits10 = rawPhone.replace(/\D/g, '').slice(-10);
  const cleanEmail = String(email || '').trim().slice(0, 150);
  const chosenCourse = String(course || configRow?.default_course || 'Full Stack Web Development (MERN)').trim().slice(0, 150);
  const chosenAssignee = String(configRow?.default_assignee || 'Admissions Desk').trim().slice(0, 120);
  const chosenPriority = ['Hot', 'Warm', 'Cold'].includes(configRow?.default_priority)
    ? configRow.default_priority
    : 'Warm';

  let leadRow = null;
  let createdNewLead = false;

  if (digits10.length >= 7) {
    const existingRes = await pool.query(
      `SELECT * FROM leads WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $1 ORDER BY id DESC LIMIT 1`,
      [digits10]
    );
    if (existingRes.rows[0]) {
      leadRow = existingRes.rows[0];
    }
  }

  if (!leadRow && cleanEmail) {
    const existingByEmail = await pool.query(
      `SELECT * FROM leads WHERE LOWER(TRIM(COALESCE(email, ''))) = LOWER($1) ORDER BY id DESC LIMIT 1`,
      [cleanEmail]
    );
    if (existingByEmail.rows[0]) {
      leadRow = existingByEmail.rows[0];
    }
  }

  if (!leadRow && (configRow?.auto_create_lead !== false)) {
    const noteText = messageText
      ? `Captured via ${sourceLabel} integration: ${messageText.slice(0, 300)}`
      : `Captured automatically via ${sourceLabel} integration`;
    const insLead = await pool.query(
      `INSERT INTO leads (
         full_name, phone, email, city, qualification, college_university,
         interested_course, lead_source, assigned_counsellor, lead_status, priority, next_follow_up_date, notes
       )
       VALUES ($1, $2, $3, '', '', '', $4, $5, $6, 'New', $7, '', $8)
       RETURNING *`,
      [
        cleanName,
        rawPhone || `${sourceLabel}-${Date.now().toString().slice(-6)}`,
        cleanEmail,
        chosenCourse,
        sourceLabel,
        chosenAssignee,
        chosenPriority,
        noteText,
      ]
    );
    leadRow = insLead.rows[0];
    createdNewLead = true;

    try {
      await createNotification({
        type: 'lead',
        title: `New ${sourceLabel} lead: ${leadRow.full_name}`,
        description: `${chosenCourse} via ${sourceLabel}${leadRow.phone ? ` • ${leadRow.phone}` : ''}`,
        category: 'Leads & Admissions',
        related_id: leadRow.id,
        entity_type: 'lead',
        event_key: `social_lead:${platform}:${leadRow.id}`,
        metadata: {
          leadId: leadRow.id,
          leadName: leadRow.full_name,
          phone: leadRow.phone,
          source: sourceLabel,
        },
      });
      if (isValidEmployeeAssignee(chosenAssignee)) {
        await createNotification({
          type: 'lead',
          title: `${sourceLabel} lead assigned to ${chosenAssignee}: ${leadRow.full_name}`,
          description: `${chosenCourse} • Priority: ${chosenPriority}`,
          category: 'Leads & Admissions',
          related_id: leadRow.id,
          entity_type: 'lead',
          event_key: `social_lead_assign:${platform}:${leadRow.id}`,
          metadata: { leadId: leadRow.id, counselor: chosenAssignee },
        });
      }
    } catch (notifErr) {
      console.warn('Social lead notification warning:', notifErr.message);
    }

    if (leadRow?.email) {
      await sendLeadAcknowledgementEmail({
        toEmail: leadRow.email,
        leadName: leadRow.full_name,
        course: leadRow.interested_course,
        source: leadRow.lead_source,
        leadId: leadRow.id,
      }).catch((emailErr) => console.warn('Social lead acknowledgement email warning:', emailErr.message));
    }
  }

  let timelineMessage = null;
  if (leadRow && (configRow?.sync_messages_to_timeline !== false) && messageText) {
    await ensureTimelineTables().catch(() => false);
    const insMsg = await pool.query(
      `INSERT INTO lead_timeline_messages (
         lead_id, direction, channel, subject, message, category, urgency,
         sender_name, sender_email, recipient_name, recipient_email
       )
       VALUES ($1, 'received', $2, $3, $4, 'Course Inquiry', $5, $6, $7, $8, '')
       RETURNING *`,
      [
        leadRow.id,
        sourceLabel,
        subjectText || `Inbound message via ${sourceLabel}`,
        messageText,
        chosenPriority === 'Hot' ? 'High' : chosenPriority === 'Cold' ? 'Low' : 'Medium',
        leadRow.full_name,
        leadRow.email || '',
        configRow?.account_name || chosenAssignee || 'Admissions Desk',
      ]
    );
    timelineMessage = insMsg.rows[0] || null;
  }

  return { leadRow, createdNewLead, timelineMessage };
}

// ==================== SUPERADMIN ROUTES (/api/admin/social-integrations) ====================
socialAdminRouter.use(requireAuth, requireRole('director', 'superadmin'), requireCsrf);

socialAdminRouter.get('/', async (req, res) => {
  try {
    await ensureSocialTables();
    const [intRes, logsRes] = await Promise.all([
      pool.query('SELECT * FROM social_integrations'),
      pool.query('SELECT * FROM social_integration_logs ORDER BY created_at DESC, id DESC LIMIT 30').catch(() => ({ rows: [] })),
    ]);

    const integrations = intRes.rows
      .sort((a, b) => (PLATFORM_ORDER[a.platform] || 99) - (PLATFORM_ORDER[b.platform] || 99))
      .map(serializeIntegration);

    return res.json({
      success: true,
      integrations,
      logs: logsRes.rows.map(serializeLog),
    });
  } catch (err) {
    console.error('Load social integrations error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load social media integrations' });
  }
});

socialAdminRouter.put(
  '/:platform',
  validateParams(platformParamSchema),
  validateBody(updateIntegrationSchema),
  async (req, res) => {
    const { platform } = req.validatedParams;
    const body = req.validatedBody;

    try {
      await ensureSocialTables();
      const existingRes = await pool.query('SELECT * FROM social_integrations WHERE platform = $1 LIMIT 1', [platform]);
      const current = existingRes.rows[0];
      if (!current) {
        return res.status(404).json({ success: false, error: 'Platform integration not found' });
      }

      const nextAccessTokenEnc = body.clearAccessToken
        ? null
        : body.accessToken
        ? encryptSecret(body.accessToken)
        : current.access_token_enc;

      const nextVerifyTokenEnc = body.webhookVerifyToken
        ? encryptSecret(body.webhookVerifyToken)
        : current.webhook_verify_token_enc;

      const nextAppSecretEnc = body.clearAppSecret
        ? null
        : body.appSecret
        ? encryptSecret(body.appSecret)
        : current.app_secret_enc;

      const nextEnabled = body.enabled !== undefined ? body.enabled : current.enabled;
      const nextAccountId = body.accountId !== undefined ? body.accountId : current.account_id;
      const mergedSettings = {
        ...(current.settings_json || {}),
        ...(body.settings || {}),
      };

      let nextStatus = current.connection_status || 'Not Configured';
      if (body.clearAccessToken || (!nextAccessTokenEnc && !nextAccountId)) {
        nextStatus = 'Not Configured';
      } else if (!nextEnabled) {
        nextStatus = nextAccessTokenEnc ? 'Configured (Paused)' : 'Not Configured';
      } else if (nextAccessTokenEnc) {
        nextStatus = current.connection_status === 'Connected' ? 'Connected' : 'Configured';
      } else {
        nextStatus = 'Configured';
      }

      const updRes = await pool.query(
        `UPDATE social_integrations
         SET display_name = COALESCE($2, display_name),
             enabled = $3,
             account_name = COALESCE($4, account_name),
             account_id = COALESCE($5, account_id),
             business_id = COALESCE($6, business_id),
             phone_or_handle = COALESCE($7, phone_or_handle),
             access_token_enc = $8,
             webhook_verify_token_enc = $9,
             app_secret_enc = $10,
             auto_create_lead = COALESCE($11, auto_create_lead),
             default_course = COALESCE($12, default_course),
             default_assignee = COALESCE($13, default_assignee),
             default_priority = COALESCE($14, default_priority),
             sync_messages_to_timeline = COALESCE($15, sync_messages_to_timeline),
             settings_json = $16::jsonb,
             connection_status = $17,
             last_error = CASE WHEN $18::boolean THEN NULL ELSE last_error END,
             updated_by = $19,
             updated_at = CURRENT_TIMESTAMP
         WHERE platform = $1
         RETURNING *`,
        [
          platform,
          body.displayName ?? null,
          nextEnabled,
          body.accountName ?? null,
          nextAccountId ?? null,
          body.businessId ?? null,
          body.phoneOrHandle ?? null,
          nextAccessTokenEnc,
          nextVerifyTokenEnc,
          nextAppSecretEnc,
          body.autoCreateLead ?? null,
          body.defaultCourse ?? null,
          body.defaultAssignee ?? null,
          body.defaultPriority ?? null,
          body.syncMessagesToTimeline ?? null,
          JSON.stringify(mergedSettings),
          nextStatus,
          Boolean(body.accessToken || body.clearAccessToken),
          req.user?.id ?? null,
        ]
      );

      const updated = updRes.rows[0];
      const log = await addIntegrationLog({
        platform,
        eventType: 'config_updated',
        status: 'success',
        summary: `${PLATFORM_LABELS[platform]} settings saved (${nextEnabled ? 'Enabled' : 'Disabled'}) by ${req.user?.name || 'Superadmin'}`,
      });

      await recordAudit(pool, {
        actor: req.user,
        action: 'social_integration_updated',
        entityType: 'social_integrations',
        entityId: platform,
        changes: {
          enabled: nextEnabled,
          accountName: updated.account_name,
          accountId: updated.account_id,
          autoCreateLead: updated.auto_create_lead,
          hasAccessToken: Boolean(nextAccessTokenEnc),
        },
        req,
      }).catch(() => null);

      return res.json({
        success: true,
        integration: serializeIntegration(updated),
        log,
      });
    } catch (err) {
      console.error('Update social integration error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to save integration settings' });
    }
  }
);

socialAdminRouter.post(
  '/:platform/generate-verify-token',
  validateParams(platformParamSchema),
  async (req, res) => {
    const { platform } = req.validatedParams;
    try {
      await ensureSocialTables();
      const newToken = `edupulse_${platform}_${crypto.randomBytes(14).toString('hex')}`;
      const enc = encryptSecret(newToken);
      const upd = await pool.query(
        `UPDATE social_integrations
         SET webhook_verify_token_enc = $2,
             updated_by = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE platform = $1
         RETURNING *`,
        [platform, enc, req.user?.id ?? null]
      );
      if (!upd.rows[0]) {
        return res.status(404).json({ success: false, error: 'Platform integration not found' });
      }
      const log = await addIntegrationLog({
        platform,
        eventType: 'webhook_token_rotated',
        status: 'success',
        summary: `Generated new Meta webhook verify token for ${PLATFORM_LABELS[platform]}`,
      });
      await recordAudit(pool, {
        actor: req.user,
        action: 'social_verify_token_rotated',
        entityType: 'social_integrations',
        entityId: platform,
        req,
      }).catch(() => null);

      return res.json({
        success: true,
        verifyToken: newToken,
        integration: serializeIntegration(upd.rows[0]),
        log,
      });
    } catch (err) {
      console.error('Generate verify token error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to generate verify token' });
    }
  }
);

socialAdminRouter.post(
  '/:platform/test',
  validateParams(platformParamSchema),
  async (req, res) => {
    const { platform } = req.validatedParams;
    try {
      await ensureSocialTables();
      const rowRes = await pool.query('SELECT * FROM social_integrations WHERE platform = $1 LIMIT 1', [platform]);
      const row = rowRes.rows[0];
      if (!row) {
        return res.status(404).json({ success: false, error: 'Platform integration not found' });
      }
      if (!row.access_token_enc) {
        return res.status(400).json({
          success: false,
          error: `No Meta Access Token saved for ${PLATFORM_LABELS[platform]}. Enter an Access Token and click Save Settings first.`,
        });
      }

      const accessToken = decryptSecret(row.access_token_enc);
      const targetNode = encodeURIComponent((row.account_id || 'me').trim());
      const fields =
        platform === 'whatsapp'
          ? (row.account_id ? 'id,display_phone_number,verified_name' : 'id,name')
          : platform === 'instagram'
          ? 'id,username,name'
          : 'id,name';

      const graphUrl = `https://graph.facebook.com/v21.0/${targetNode}?fields=${fields}`;
      const graphRes = await fetch(graphUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(8000),
      });
      const graphJson = await graphRes.json().catch(() => ({}));

      if (!graphRes.ok || graphJson?.error) {
        const errMsg = graphJson?.error?.message || `Meta Graph API returned HTTP ${graphRes.status}`;
        const updErr = await pool.query(
          `UPDATE social_integrations
           SET connection_status = 'Error',
               last_tested_at = CURRENT_TIMESTAMP,
               last_error = $2,
               updated_at = CURRENT_TIMESTAMP
           WHERE platform = $1
           RETURNING *`,
          [platform, errMsg.slice(0, 400)]
        );
        const log = await addIntegrationLog({
          platform,
          eventType: 'connection_test',
          status: 'error',
          summary: `Connection test failed: ${errMsg.slice(0, 220)}`,
        });
        return res.status(502).json({
          success: false,
          error: errMsg,
          integration: serializeIntegration(updErr.rows[0]),
          log,
        });
      }

      const resolvedName =
        graphJson.verified_name ||
        graphJson.name ||
        graphJson.username ||
        row.account_name ||
        '';
      const resolvedPhoneOrHandle =
        graphJson.display_phone_number ||
        (graphJson.username ? `@${graphJson.username}` : row.phone_or_handle) ||
        '';

      const updOk = await pool.query(
        `UPDATE social_integrations
         SET connection_status = 'Connected',
             account_name = COALESCE(NULLIF($2, ''), account_name),
             phone_or_handle = COALESCE(NULLIF($3, ''), phone_or_handle),
             last_tested_at = CURRENT_TIMESTAMP,
             last_error = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE platform = $1
         RETURNING *`,
        [platform, resolvedName, resolvedPhoneOrHandle]
      );
      const log = await addIntegrationLog({
        platform,
        eventType: 'connection_test',
        status: 'success',
        summary: `Verified Meta Graph API connection (${resolvedName || targetNode})`,
        payloadPreview: { id: graphJson.id, name: resolvedName || null },
      });

      return res.json({
        success: true,
        remoteInfo: graphJson,
        integration: serializeIntegration(updOk.rows[0]),
        log,
      });
    } catch (err) {
      const errMsg = err?.message || 'Network timeout reaching Meta Graph API';
      await pool.query(
        `UPDATE social_integrations
         SET connection_status = 'Error',
             last_tested_at = CURRENT_TIMESTAMP,
             last_error = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE platform = $1`,
        [platform, errMsg.slice(0, 400)]
      ).catch(() => null);
      const log = await addIntegrationLog({
        platform,
        eventType: 'connection_test',
        status: 'error',
        summary: `Connection test error: ${errMsg.slice(0, 220)}`,
      });
      return res.status(502).json({ success: false, error: errMsg, log });
    }
  }
);

socialAdminRouter.post(
  '/:platform/simulate-lead',
  validateParams(platformParamSchema),
  validateBody(simulateLeadSchema),
  async (req, res) => {
    const { platform } = req.validatedParams;
    const body = req.validatedBody;
    try {
      await ensureSocialTables();
      const rowRes = await pool.query('SELECT * FROM social_integrations WHERE platform = $1 LIMIT 1', [platform]);
      const configRow = rowRes.rows[0];
      if (!configRow) {
        return res.status(404).json({ success: false, error: 'Platform integration not found' });
      }

      const sourceLabel = PLATFORM_LABELS[platform];
      const defaultMsg =
        platform === 'whatsapp'
          ? 'Hi, I saw your WhatsApp ad and want details about batch timings and fees.'
          : platform === 'facebook'
          ? 'Submitted Facebook Lead Ad form requesting syllabus and scholarship details.'
          : 'Sent an Instagram DM asking about upcoming classes and admission process.';

      const { leadRow, createdNewLead, timelineMessage } = await upsertSocialLeadAndMessage({
        platform,
        configRow,
        leadName: body.name || `Test ${sourceLabel} Student`,
        phone: body.phone || `+91 98${Math.floor(10000000 + Math.random() * 89999999)}`,
        email: body.email || '',
        course: body.course || configRow.default_course || 'Full Stack Web Development (MERN)',
        messageText: body.message || defaultMsg,
        subjectText: `Test ${sourceLabel} Inquiry`,
      });

      await pool.query(
        'UPDATE social_integrations SET last_webhook_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE platform = $1',
        [platform]
      );

      const log = await addIntegrationLog({
        platform,
        eventType: 'inbound_lead',
        status: 'success',
        summary: `${createdNewLead ? 'Created new' : 'Matched existing'} ${sourceLabel} lead "${leadRow?.full_name || 'Student'}"${timelineMessage ? ' & synced to Timeline' : ''}`,
        leadId: leadRow?.id || null,
        payloadPreview: { simulated: true, phone: leadRow?.phone || null },
      });

      return res.status(201).json({
        success: true,
        createdNewLead,
        lead: leadRow
          ? { id: leadRow.id, name: leadRow.full_name, phone: leadRow.phone, source: leadRow.lead_source }
          : null,
        log,
      });
    } catch (err) {
      console.error('Simulate social lead error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to simulate inbound social lead' });
    }
  }
);

socialAdminRouter.post(
  '/:platform/disconnect',
  validateParams(platformParamSchema),
  async (req, res) => {
    const { platform } = req.validatedParams;
    try {
      await ensureSocialTables();
      const upd = await pool.query(
        `UPDATE social_integrations
         SET enabled = FALSE,
             access_token_enc = NULL,
             app_secret_enc = NULL,
             connection_status = 'Not Configured',
             last_error = NULL,
             updated_by = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE platform = $1
         RETURNING *`,
        [platform, req.user?.id ?? null]
      );
      if (!upd.rows[0]) {
        return res.status(404).json({ success: false, error: 'Platform integration not found' });
      }

      const log = await addIntegrationLog({
        platform,
        eventType: 'config_updated',
        status: 'warning',
        summary: `${PLATFORM_LABELS[platform]} disconnected & credentials cleared by ${req.user?.name || 'Superadmin'}`,
      });
      await recordAudit(pool, {
        actor: req.user,
        action: 'social_integration_disconnected',
        entityType: 'social_integrations',
        entityId: platform,
        req,
      }).catch(() => null);

      return res.json({
        success: true,
        integration: serializeIntegration(upd.rows[0]),
        log,
      });
    } catch (err) {
      console.error('Disconnect social integration error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to disconnect integration' });
    }
  }
);

// ==================== META WEBHOOK ENDPOINTS (/api/webhooks/social) ====================
socialWebhookRouter.get('/:platform', validateParams(platformParamSchema), async (req, res) => {
  const { platform } = req.validatedParams;
  const mode = String(req.query['hub.mode'] || '');
  const verifyToken = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');

  try {
    await ensureSocialTables();
    const rowRes = await pool.query('SELECT * FROM social_integrations WHERE platform = $1 LIMIT 1', [platform]);
    const row = rowRes.rows[0];
    if (!row || !row.webhook_verify_token_enc) {
      return res.status(403).send('Verify token not configured');
    }

    const expectedToken = decryptSecret(row.webhook_verify_token_enc);
    const a = Buffer.from(verifyToken, 'utf8');
    const b = Buffer.from(expectedToken, 'utf8');
    if (mode === 'subscribe' && a.length === b.length && crypto.timingSafeEqual(a, b)) {
      await addIntegrationLog({
        platform,
        eventType: 'webhook_verify',
        status: 'success',
        summary: `Meta webhook handshake verified for ${PLATFORM_LABELS[platform]}`,
      });
      return res.status(200).send(challenge);
    }

    await addIntegrationLog({
      platform,
      eventType: 'webhook_verify',
      status: 'error',
      summary: `Rejected Meta webhook handshake (token mismatch)`,
    });
    return res.status(403).send('Forbidden');
  } catch (err) {
    console.error('Social webhook verification error:', err.message);
    return res.status(500).send('Verification error');
  }
});

socialWebhookRouter.post('/:platform', validateParams(platformParamSchema), async (req, res) => {
  const { platform } = req.validatedParams;
  try {
    await ensureSocialTables();
    const rowRes = await pool.query('SELECT * FROM social_integrations WHERE platform = $1 LIMIT 1', [platform]);
    const configRow = rowRes.rows[0];
    if (!configRow) {
      return res.status(404).json({ received: false });
    }

    if (configRow.app_secret_enc) {
      const sigHeader = String(req.get('x-hub-signature-256') || '');
      const appSecret = decryptSecret(configRow.app_secret_enc);
      const rawBuf = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
      const expectedSig = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBuf).digest('hex')}`;
      const a = Buffer.from(sigHeader, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        await addIntegrationLog({
          platform,
          eventType: 'error',
          status: 'error',
          summary: 'Rejected webhook payload due to invalid X-Hub-Signature-256',
        });
        return res.status(401).json({ received: false, error: 'Invalid webhook signature' });
      }
    }

    if (!configRow.enabled) {
      return res.status(200).json({ received: true, ignored: 'integration_disabled' });
    }

    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
    let processedCount = 0;

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const val = change?.value || {};
        if (platform === 'whatsapp' && Array.isArray(val.messages)) {
          const contactMap = new Map();
          for (const c of Array.isArray(val.contacts) ? val.contacts : []) {
            if (c?.wa_id) contactMap.set(c.wa_id, c?.profile?.name || '');
          }
          for (const msg of val.messages) {
            const fromWaId = msg?.from || '';
            const textBody = msg?.text?.body || msg?.button?.text || `[${msg?.type || 'message'}]`;
            const { leadRow } = await upsertSocialLeadAndMessage({
              platform,
              configRow,
              leadName: contactMap.get(fromWaId) || `WhatsApp ${fromWaId.slice(-4)}`,
              phone: fromWaId,
              messageText: textBody,
              subjectText: 'Inbound WhatsApp Message',
            });
            await addIntegrationLog({
              platform,
              eventType: 'inbound_message',
              status: 'success',
              summary: `Received WhatsApp message from ${contactMap.get(fromWaId) || fromWaId}`,
              leadId: leadRow?.id || null,
            });
            processedCount++;
          }
        } else if (val.leadgen_id || change?.field === 'leadgen') {
          const { leadRow } = await upsertSocialLeadAndMessage({
            platform,
            configRow,
            leadName: val.full_name || `${PLATFORM_LABELS[platform]} Lead #${String(val.leadgen_id || '').slice(-5)}`,
            phone: val.phone_number || '',
            email: val.email || '',
            course: val.course || configRow.default_course || '',
            messageText: `Lead Ad submission received (Form ID: ${val.form_id || 'N/A'}, Lead ID: ${val.leadgen_id || 'N/A'})`,
            subjectText: `${PLATFORM_LABELS[platform]} Lead Ad Submission`,
          });
          await addIntegrationLog({
            platform,
            eventType: 'inbound_lead',
            status: 'success',
            summary: `Captured ${PLATFORM_LABELS[platform]} Lead Ad event (${val.leadgen_id || 'webhook'})`,
            leadId: leadRow?.id || null,
          });
          processedCount++;
        }
      }

      const messaging = Array.isArray(entry?.messaging) ? entry.messaging : [];
      for (const m of messaging) {
        const textBody = m?.message?.text;
        const senderId = m?.sender?.id;
        if (textBody && senderId) {
          const { leadRow } = await upsertSocialLeadAndMessage({
            platform,
            configRow,
            leadName: `${PLATFORM_LABELS[platform]} User ${String(senderId).slice(-5)}`,
            phone: '',
            messageText: textBody,
            subjectText: `Inbound ${PLATFORM_LABELS[platform]} DM`,
          });
          await addIntegrationLog({
            platform,
            eventType: 'inbound_message',
            status: 'success',
            summary: `Received ${PLATFORM_LABELS[platform]} DM from sender ${String(senderId).slice(-6)}`,
            leadId: leadRow?.id || null,
          });
          processedCount++;
        }
      }
    }

    await pool.query(
      'UPDATE social_integrations SET last_webhook_at = CURRENT_TIMESTAMP, connection_status = $2, updated_at = CURRENT_TIMESTAMP WHERE platform = $1',
      [platform, 'Connected']
    );

    return res.status(200).json({ received: true, processedCount });
  } catch (err) {
    console.error('Social webhook POST error:', err.message);
    return res.status(500).json({ received: false, error: 'Webhook processing error' });
  }
});

export { socialAdminRouter, socialWebhookRouter };

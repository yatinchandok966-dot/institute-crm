import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, isConnected, withDbContext } from './db.js';
import { requireAuth, requireCsrf, requireRole } from './middleware/auth.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { authRouter, adminRouter } from './routes/auth.js';
import emailCampaignsRouter, { brevoInboundWebhookRouter } from './routes/emailCampaigns.js';
import enrollmentsRouter from './routes/enrollments.js';
import demosRouter from './routes/demos.js';
import demoClassesRouter from './routes/demoClasses.js';
import trainerScheduleRouter from './routes/trainerSchedule.js';
import studentPortalRouter from './routes/studentPortal.js';
import adminCertificatesRouter from './routes/adminCertificates.js';
import adminStudentRequestsRouter from './routes/adminStudentRequests.js';
import { socialAdminRouter, socialWebhookRouter } from './routes/social.js';
import { collegesRouter } from './routes/colleges.js';
import { recordAudit } from './utils/audit.js';
import { sendRealLeadEmail, isEmailDeliveryConfigured } from './utils/mailer.js';
import { ensureTimelineTables } from './utils/timelineTables.js';
import { ensureSocialTables } from './utils/socialTables.js';
import { ensureCollegeTables } from './utils/collegeTables.js';
import { ensureEmailTables } from './utils/emailTables.js';
import { syncStudentBatchEverywhere } from './utils/batchSync.js';
import {
  ensureDemoTables,
  resolveEffectiveTrainerId,
  formatDemoSessionRow,
  DEMO_SESSION_SELECT_SQL,
} from './utils/demoTables.js';
import {
  ensureScheduleTables,
  formatTrainerMeetingRow,
} from './utils/scheduleTables.js';
import { ensureTrainerProfileColumns } from './utils/trainerProfileSchema.js';
import { ensureStudentAuthTables } from './utils/studentAuthTables.js';
import { provisionStudentAccountAndSendActivation } from './services/studentAccountService.js';
import {
  sendStudentWelcomeEmail,
  sendLeadAcknowledgementEmail,
  sendStudentFeePaymentEmail,
  sendStudentFeeReversalEmail,
  sendStudentUpdateEmail,
  sendTrainerBatchAssignedEmail,
  isDeliverableEmail,
} from './services/emailService.js';
import {
  createNotification,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  clearReadNotifications,
  ensureNotificationsTable,
  checkLeadFollowUpNotification,
  syncDueAndOverdueNotifications,
  syncEnrollmentFeeNotificationsById,
  notifyStudent,
  notifyBatchStudents,
  notifyAllActiveStudents,
  syncStudentFeeNotifications,
  isValidEmployeeAssignee,
  isConvertedLeadStatus,
  isLostLeadStatus,
  isTerminalLeadStatus,
  formatINR,
  toISTDateStr,
  getTodayISTDateStr,
  getAutoFollowUpDateTime,
  checkAndNotifyTrainerBatchFull
} from './notificationHelper.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, 'data_store.json');

const app = express();
const PORT = process.env.PORT || 5000;

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));

const allowedOrigins = (
  process.env.CORS_ALLOWED_ORIGINS ||
  'https://institute-crm-eight.vercel.app,http://localhost:3000,http://localhost:5173'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      const isLocalDevOrigin =
        process.env.NODE_ENV !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin || '');
      if (!origin || allowedOrigins.includes(origin) || isLocalDevOrigin) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(cookieParser());
app.use(
  express.json({
    limit: '100kb',
    verify: (req, _res, buf) => {
      if (req.originalUrl?.startsWith('/api/webhooks/')) {
        req.rawBody = buf;
      }
    },
  })
);

// Helper to run queries with RLS context when authenticated
const dbQuery = (req, sql, params = []) =>
  req?.user ? withDbContext(req.user, (client) => client.query(sql, params)) : pool.query(sql, params);

// Auth, Director/Superadmin & Social Webhook routes
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api/admin/social-integrations', socialAdminRouter);
app.use('/api/webhooks/social', socialWebhookRouter);
app.use('/api/webhooks/brevo', brevoInboundWebhookRouter);
app.use('/api/colleges', collegesRouter);

// Public course catalog (approved public fields only)
const publicReadLimiter = createRateLimiter({
  keyPrefix: 'public_courses_ip',
  windowMs: 5 * 60 * 1000,
  maxHits: 120,
  failClosed: false,
});

app.get('/api/public/courses', publicReadLimiter, async (req, res) => {
  try {
    const result = await dbQuery(req, 
      `SELECT id, name, duration_weeks AS "durationWeeks"
       FROM courses
       WHERE COALESCE(is_active, TRUE) = TRUE
       ORDER BY id ASC`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Public courses error:', err.message);
    return res.status(500).json({ error: 'Failed to load courses' });
  }
});

app.get('/api/public/colleges', publicReadLimiter, async (req, res) => {
  try {
    await ensureCollegeTables().catch(() => false);
    const result = await dbQuery(req,
      `SELECT id, name, city
       FROM partner_colleges
       ORDER BY name ASC`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Public colleges error:', err.message);
    return res.status(500).json({ error: 'Failed to load partner colleges' });
  }
});

// Rate limiter for public inquiry submission
const publicLeadLimiter = createRateLimiter({
  keyPrefix: 'public_lead_ip',
  windowMs: 15 * 60 * 1000,
  maxHits: 15,
  failClosed: true,
});

// Rate limiter for general authenticated API traffic
const apiLimiter = createRateLimiter({
  keyPrefix: 'api_general',
  windowMs: 5 * 60 * 1000,
  maxHits: 600,
  failClosed: false,
});

// Global API security gate: protects every private endpoint with Auth + CSRF + RBAC
app.use('/api', (req, res, next) => {
  const reqPath = req.path;
  const method = req.method.toUpperCase();

  if (reqPath === '/health' && method === 'GET') return next();
  if ((reqPath === '/public/courses' || reqPath === '/public/colleges') && method === 'GET') return next();
  if (reqPath === '/leads' && method === 'POST') return publicLeadLimiter(req, res, next);
  if (reqPath.startsWith('/auth/') || reqPath === '/auth') return next();
  if (reqPath.startsWith('/admin/') || reqPath === '/admin') return next();
  if (reqPath.startsWith('/whatsapp')) return next();

  return requireAuth(req, res, () =>
    apiLimiter(req, res, () =>
      requireCsrf(req, res, () => {
        if (reqPath.startsWith('/notifications')) {
          return requireRole('director', 'counselor', 'trainer', 'student')(req, res, next);
        }
        if (reqPath.startsWith('/admin-certificates') || reqPath.startsWith('/admin-student-requests')) {
          return requireRole('director', 'counselor')(req, res, next);
        }
        if (reqPath.startsWith('/demo-classes')) {
          if (method === 'DELETE') return requireRole('director')(req, res, next);
          return requireRole('director', 'counselor', 'trainer')(req, res, next);
        }
        if (reqPath.startsWith('/demos')) {
          if (method === 'POST' && reqPath === '/demos') {
            return requireRole('director', 'counselor')(req, res, next);
          }
          if (method === 'DELETE') {
            return requireRole('director', 'counselor')(req, res, next);
          }
          return requireRole('director', 'counselor', 'trainer')(req, res, next);
        }
        if (reqPath.startsWith('/trainer/')) {
          if (method === 'DELETE') {
            return requireRole('director', 'counselor')(req, res, next);
          }
          return requireRole('director', 'counselor', 'trainer')(req, res, next);
        }
        if (reqPath.startsWith('/student/')) {
          return requireRole('student')(req, res, next);
        }
        if (method === 'DELETE') {
          return requireRole('director')(req, res, next);
        }
        if (reqPath.startsWith('/fees') || reqPath.startsWith('/leads') || reqPath.startsWith('/admissions') || reqPath.startsWith('/email')) {
          return requireRole('director', 'counselor')(req, res, next);
        }
        if (reqPath.startsWith('/trainers') && method !== 'GET') {
          return requireRole('director')(req, res, next);
        }
        if (method !== 'GET') {
          return requireRole('director', 'counselor')(req, res, next);
        }
        return requireRole('director', 'counselor', 'trainer')(req, res, next);
      })
    )
  );
});

app.use('/api/email', emailCampaignsRouter);
app.use('/api', enrollmentsRouter);
app.use('/api/demos', demosRouter);
app.use('/api/demo-classes', demoClassesRouter);
app.use('/api/trainer', trainerScheduleRouter);
app.use('/api/student', studentPortalRouter);
app.use('/api/admin-certificates', adminCertificatesRouter);
app.use('/api/admin-student-requests', adminStudentRequestsRouter);

// Lazy-load Baileys WhatsApp gateway only on persistent Node.js servers (never in Vercel serverless)
let whatsappModuleCache = null;
async function getWhatsAppModule() {
  if (whatsappModuleCache) return whatsappModuleCache;
  if (process.env.VERCEL) return null;
  try {
    whatsappModuleCache = await import('./Whatsapp.js');
    return whatsappModuleCache;
  } catch (err) {
    console.warn('WhatsApp gateway module unavailable:', err.message);
    return null;
  }
}

app.get('/api/whatsapp/status', async (req, res) => {
  const wa = await getWhatsAppModule();
  if (!wa) {
    return res.json({
      status: 'UNAVAILABLE_SERVERLESS',
      connected: false,
      ready: false,
      qr: null,
      qrCode: null,
      qrDataUrl: null,
      phone: null,
      connectedNumber: null,
      lastError: 'WhatsApp Web gateway requires a persistent Node.js server.',
    });
  }
  return res.json(wa.getWhatsAppState());
});

app.post('/api/whatsapp/send', async (req, res) => {
  const { phone, message } = req.body || {};
  if (!phone || !message) {
    return res.status(400).json({ success: false, error: 'Phone and message are required' });
  }
  const wa = await getWhatsAppModule();
  if (!wa) {
    return res.status(503).json({
      success: false,
      error: 'WhatsApp Web gateway is unavailable in serverless mode.',
    });
  }
  const result = await wa.sendWhatsAppMessage(phone, message);
  if (!result?.success) return res.status(400).json(result);
  return res.json({ success: true, message: 'Message sent via WhatsApp' });
});

app.post('/api/whatsapp/remind-fee', async (req, res) => {
  const { phone, studentName, course, dueFee, totalFee, paidFee, paymentPlan } = req.body || {};
  if (!phone || !dueFee) {
    return res.status(400).json({ success: false, error: 'Phone and dueFee are required' });
  }
  const wa = await getWhatsAppModule();
  if (!wa) {
    return res.status(503).json({
      success: false,
      error: 'WhatsApp Web gateway is unavailable in serverless mode.',
    });
  }
  const result = await wa.sendPendingFeeReminder(
    phone,
    studentName,
    course,
    dueFee,
    totalFee,
    paidFee,
    paymentPlan
  );
  if (!result?.success) return res.status(400).json(result);
  return res.json({ success: true, message: 'Fee reminder sent via WhatsApp' });
});

app.post('/api/whatsapp/logout', async (req, res) => {
  const wa = await getWhatsAppModule();
  if (!wa) {
    return res.json({ success: true });
  }
  const result = await wa.logoutWhatsApp();
  return res.json(result || { success: true });
});

app.post('/api/whatsapp/restart', async (req, res) => {
  const wa = await getWhatsAppModule();
  if (!wa) {
    return res.json({ success: true });
  }
  const result = await wa.logoutWhatsApp();
  return res.json(result || { success: true });
});

// Health and DB status
app.get('/api/health', async (req, res) => {
  let dbConnected = isConnected;
  try {
    await dbQuery(req, 'SELECT 1');
    dbConnected = true;
  } catch (err) {
    dbConnected = false;
  }

  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    database: {
      engine: 'PostgreSQL',
      connected: dbConnected,
      mode: dbConnected ? 'PostgreSQL Live' : 'Disconnected'
    }
  });
});

// ==========================================
// Admissions & Students Synchronization
// ==========================================
const syncDueFollowUpLeadStatuses = async (req = null) => {
  try {
    const todayYmd = getTodayISTDateStr();
    await dbQuery(
      req,
      `UPDATE leads
       SET lead_status = 'Follow-up Required'
       WHERE deleted_at IS NULL
         AND converted_at IS NULL
         AND next_follow_up_date IS NOT NULL
         AND TO_CHAR(next_follow_up_date AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') <= $1
         AND LOWER(TRIM(COALESCE(lead_status, ''))) NOT IN (
           'follow-up required', 'converted', 'admitted', 'lead confirmed (admitted)', 'converted / lost', 'lost', 'closed', 'not interested', 'junk', 'dead'
         )`,
      [todayYmd]
    );
  } catch (err) {
    console.warn('Due follow-up status sync warning:', err.message);
  }
};

const cleanupDuplicateLeads = async (req = null) => {
  try {
    await dbQuery(req, `
      DELETE FROM leads
      WHERE deleted_at IS NULL
      AND id NOT IN (
        SELECT MAX(id)
        FROM leads
        WHERE deleted_at IS NULL
        GROUP BY RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10)
      )
      AND phone IS NOT NULL
      AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) >= 10
    `);
  } catch (err) {
    console.warn('Cleanup duplicate leads warning:', err.message);
  }
};

function isMatchCourse(targetCourse, course) {
  if (!targetCourse || !course) return false;
  const target = String(targetCourse).trim().toLowerCase();
  const cName = String(course.name || '').trim().toLowerCase();
  const cCode = String(course.code || '').trim().toLowerCase();

  if (!target || (!cName && !cCode)) return false;
  if (target === cName || target === cCode) return true;

  const parenMatch = cName.match(/\(([^)]+)\)/);
  if (parenMatch && parenMatch[1].trim().toLowerCase() === target) {
    return true;
  }

  if (target.length >= 3 && (cName.includes(target) || target.includes(cName))) {
    return true;
  }

  const targetTokens = target.split(/[\s,()/-]+/).filter(t => t.length >= 3);
  const nameTokens = cName.split(/[\s,()/-]+/).filter(t => t.length >= 3);
  if (targetTokens.some(t => nameTokens.includes(t))) {
    return true;
  }

  return false;
}

const TIMELINE_PREFIX = '__TIMELINE__:';
const TIMELINE_META_PREFIX = '__TIMELINE_META__:';

function mapUrgencyFromPriority(priority) {
  const p = String(priority || 'Warm').toLowerCase();
  if (p === 'hot' || p === 'urgent' || p === 'high') return 'High';
  if (p === 'cold' || p === 'low') return 'Low';
  return 'Medium';
}

function mapPriorityFromUrgency(urgency) {
  const u = String(urgency || '').toLowerCase();
  if (u === 'critical' || u === 'urgent' || u === 'high' || u === 'hot') return 'Hot';
  if (u === 'low' || u === 'cold') return 'Cold';
  return 'Warm';
}

function formatTimelineProfileRow(row) {
  if (!row) return null;
  return {
    leadId: row.lead_id,
    leadName: row.lead_name || '',
    urgency: row.urgency || 'Medium',
    category: row.category || 'Course Inquiry',
    channel: row.communication_channel || 'WhatsApp',
    communicationChannel: row.communication_channel || 'WhatsApp',
    lastSubject: row.last_subject || '',
    lastMessage: row.last_message || '',
    mailSenderKey: row.mail_sender_key || '',
    mailFromName: row.mail_from_name || '',
    mailFromEmail: row.mail_from_email || '',
    mailToName: row.mail_to_name || '',
    mailToEmail: row.mail_to_email || '',
    mailTemplateId: row.mail_template_id || 'demo',
    updatedBy: row.updated_by || '',
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function formatTimelineMessageRow(row) {
  const createdIso = row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString();
  return {
    id: `msg_${row.id}`,
    dbId: row.id,
    direction: row.direction === 'received' ? 'received' : 'sent',
    channel: row.channel || 'WhatsApp',
    subject: row.subject || '',
    message: row.message || '',
    category: row.category || 'Course Inquiry',
    urgency: row.urgency || 'Medium',
    author: row.sender_name || 'Admissions Desk',
    fromName: row.sender_name || 'Admissions Desk',
    fromEmail: row.sender_email || '',
    toName: row.recipient_name || '',
    toEmail: row.recipient_email || '',
    templateId: row.template_id || '',
    emailDelivered: Boolean(row.email_delivered),
    deliveryProvider: row.delivery_provider || 'none',
    deliveryMessageId: row.delivery_message_id || null,
    date: createdIso.replace('T', ' ').substring(0, 16),
    timestamp: createdIso,
  };
}

function parseLeadActivityByLeadId(noteRows = [], callRows = [], timelineMsgRows = [], timelineProfileRows = []) {
  const byLead = new Map();
  const seenCommKeys = new Map();
  const ensure = (leadId) => {
    const key = Number(leadId);
    if (!byLead.has(key)) {
      byLead.set(key, {
        notesList: [],
        communications: [],
        callHistory: [],
        meta: null,
      });
      seenCommKeys.set(key, new Set());
    }
    return byLead.get(key);
  };

  for (const prof of timelineProfileRows) {
    if (!prof || prof.lead_id == null) continue;
    const bucket = ensure(prof.lead_id);
    bucket.meta = formatTimelineProfileRow(prof);
  }

  for (const row of timelineMsgRows) {
    if (!row || row.lead_id == null) continue;
    const bucket = ensure(row.lead_id);
    const formatted = formatTimelineMessageRow(row);
    const dedupeKey = `${formatted.direction}|${formatted.channel}|${formatted.subject}|${formatted.message}`;
    seenCommKeys.get(Number(row.lead_id)).add(dedupeKey);
    bucket.communications.push(formatted);
  }

  for (const row of noteRows) {
    if (!row || row.lead_id == null) continue;
    const bucket = ensure(row.lead_id);
    const raw = String(row.note_text || '');
    const createdIso = row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString();
    const formattedDate = createdIso.replace('T', ' ').substring(0, 16);

    if (raw.startsWith(TIMELINE_META_PREFIX)) {
      try {
        const parsedMeta = JSON.parse(raw.slice(TIMELINE_META_PREFIX.length));
        if (!bucket.meta) {
          bucket.meta = parsedMeta;
        }
      } catch {}
    } else if (raw.startsWith(TIMELINE_PREFIX)) {
      try {
        const parsedComm = JSON.parse(raw.slice(TIMELINE_PREFIX.length));
        const item = {
          id: row.id,
          direction: parsedComm.direction === 'received' ? 'received' : 'sent',
          channel: parsedComm.channel || 'WhatsApp',
          subject: parsedComm.subject || '',
          message: parsedComm.message || '',
          category: parsedComm.category || 'Course Inquiry',
          urgency: parsedComm.urgency || 'Medium',
          author: parsedComm.author || row.author || 'Counselor',
          fromName: parsedComm.fromName || parsedComm.author || row.author || 'Admissions Desk',
          fromEmail: parsedComm.fromEmail || '',
          toName: parsedComm.toName || '',
          toEmail: parsedComm.toEmail || '',
          emailDelivered: Boolean(parsedComm.emailDelivered),
          date: parsedComm.date || formattedDate,
          timestamp: createdIso,
        };
        const dedupeKey = `${item.direction}|${item.channel}|${item.subject}|${item.message}`;
        const seen = seenCommKeys.get(Number(row.lead_id));
        if (!seen.has(dedupeKey)) {
          seen.add(dedupeKey);
          bucket.communications.push(item);
        }
      } catch {}
    } else if (raw.trim()) {
      bucket.notesList.push({
        id: row.id,
        text: raw,
        date: formattedDate,
        author: row.author || 'Counselor',
      });
    }
  }

  for (const bucket of byLead.values()) {
    if (bucket.communications.length > 1) {
      bucket.communications.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
    }
  }

  for (const c of callRows) {
    if (!c || c.lead_id == null) continue;
    const bucket = ensure(c.lead_id);
    const callIso = c.call_time ? new Date(c.call_time).toISOString() : new Date().toISOString();
    bucket.callHistory.push({
      id: c.id,
      date: callIso.replace('T', ' ').substring(0, 16),
      duration: c.duration || '2m 00s',
      outcome: c.call_outcome || 'Connected',
      notes: c.remarks || '',
      counselor: c.counselor || 'Counselor',
    });
  }

  return byLead;
}

// Comprehensive Dashboard stats endpoint (100% Direct from PostgreSQL)
let cachedHasLifecycleCols = null;
async function hasLifecycleColumns(client) {
  if (cachedHasLifecycleCols === true) return true;
  try {
    const r = await client.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'enrollments' AND column_name = 'lifecycle_status'
       LIMIT 1`
    );
    cachedHasLifecycleCols = r.rows.length > 0;
  } catch {
    cachedHasLifecycleCols = false;
  }
  return cachedHasLifecycleCols;
}

let cachedHasFeesPaidCol = null;
async function hasFeesPaidColumn(client) {
  if (cachedHasFeesPaidCol !== null) return cachedHasFeesPaidCol;
  try {
    const r = await client.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'fee_payments' AND column_name = 'fees_paid'
       LIMIT 1`
    );
    cachedHasFeesPaidCol = r.rows.length > 0;
  } catch {
    cachedHasFeesPaidCol = false;
  }
  return cachedHasFeesPaidCol;
}

app.get('/api/dashboard/stats', async (req, res) => {
  try {
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole ? await resolveEffectiveTrainerId(req.user) : null;

    const runDashboardQueries = async (client) => {
      await ensureTimelineTables().catch(() => false);
      await ensureDemoTables().catch(() => false);
      await ensureScheduleTables().catch(() => false);
      await syncDueFollowUpLeadStatuses(req);
      const [hasLifecycle, hasFeesPaid] = await Promise.all([
        hasLifecycleColumns(client),
        hasFeesPaidColumn(client),
      ]);
      const batchQuery = hasLifecycle
        ? `
          SELECT b.*, t.name as trainer_name, c.name as course_name,
            COALESCE((
              SELECT COUNT(*)::int FROM enrollments e
              WHERE e.batch_id = b.id
                AND e.deleted_at IS NULL
                AND COALESCE(e.lifecycle_status, 'Active') IN ('Active', 'On Hold')
            ), b.current_enrolled, 0) AS active_enrolled_count
          FROM batches b
          LEFT JOIN trainers t ON b.trainer_id = t.id
          LEFT JOIN courses c ON b.course_id = c.id
          ORDER BY b.id ASC
        `
        : `
          SELECT b.*, t.name as trainer_name, c.name as course_name, b.current_enrolled AS active_enrolled_count
          FROM batches b
          LEFT JOIN trainers t ON b.trainer_id = t.id
          LEFT JOIN courses c ON b.course_id = c.id
          ORDER BY b.id ASC
        `;
      const admissionsQuery = hasLifecycle
        ? `
          SELECT a.*,
            e.id AS enrollment_id,
            COALESCE(e.lifecycle_status, 'Active') AS lifecycle_status,
            e.withdrawal_approval_status,
            TO_CHAR(e.withdrawal_date, 'YYYY-MM-DD') AS withdrawal_date,
            e.withdrawal_reason,
            e.withdrawal_remarks,
            COALESCE(e.refund_amount, 0) AS refund_amount,
            COALESCE(e.fee_waiver_amount, 0) AS fee_waiver_amount,
            e.policy_adjusted_due
          FROM admissions a
          LEFT JOIN LATERAL (
            SELECT enr.*
            FROM enrollments enr
            LEFT JOIN students st ON st.id = enr.student_id
            LEFT JOIN courses cr ON cr.id = enr.course_id
            WHERE enr.deleted_at IS NULL
              AND (
                enr.admission_id = a.id
                OR (a.admission_no IS NOT NULL AND st.admission_no = a.admission_no)
                OR (
                  enr.admission_id IS NULL
                  AND (st.admission_no IS NULL OR st.admission_no = '' OR st.admission_no = a.admission_no)
                  AND a.phone IS NOT NULL AND a.phone <> ''
                  AND st.phone IS NOT NULL AND st.phone <> ''
                  AND RIGHT(REGEXP_REPLACE(st.phone, '[^0-9]', '', 'g'), 10) = RIGHT(REGEXP_REPLACE(a.phone, '[^0-9]', '', 'g'), 10)
                  AND (cr.name IS NULL OR LOWER(TRIM(cr.name)) = LOWER(TRIM(a.course)))
                )
              )
            ORDER BY
              (enr.admission_id = a.id) DESC,
              (st.admission_no = a.admission_no) DESC,
              ABS(COALESCE(enr.enrollment_date, a.admission_date) - a.admission_date) ASC,
              enr.id DESC
            LIMIT 1
          ) e ON true
          WHERE a.student_deleted IS NOT TRUE
          ORDER BY a.id DESC
        `
        : `SELECT * FROM admissions WHERE student_deleted IS NOT TRUE ORDER BY id DESC`;
      const studentsQuery = hasLifecycle
        ? `
          SELECT
            s.id,
            e.id AS "enrollmentId",
            e.batch_id AS "batchId",
            COALESCE(e.lifecycle_status, 'Active') AS "lifecycleStatus",
            e.withdrawal_approval_status AS "withdrawalApprovalStatus",
            TO_CHAR(e.withdrawal_date, 'YYYY-MM-DD') AS "withdrawalDate",
            e.withdrawal_reason AS "withdrawalReason",
            e.withdrawal_remarks AS "withdrawalRemarks",
            COALESCE(e.refund_amount, 0) AS "refundAmount",
            COALESCE(e.fee_waiver_amount, 0) AS "feeWaiverAmount",
            e.policy_adjusted_due AS "policyAdjustedDue",
            s.student_id_code AS "studentId",
            CONCAT_WS(' ', s.first_name, s.last_name) AS name,
            s.first_name AS "firstName",
            s.last_name AS "lastName",
            s.email,
            s.phone,
            s.guardian_name AS guardian,
            s.guardian_phone AS "guardianPhone",
            s.address,
            TO_CHAR(s.date_of_birth, 'YYYY-MM-DD') AS "dob",
            s.gender,
            s.qualification,
            s.college,
            s.passing_year AS "passingYear",
            COALESCE(s.admission_no, a.admission_no) AS "admissionNo",
            s.enrollment_status AS status,
            s.activation_email_status AS "activationEmailStatus",
            s.activation_email_sent_at AS "activationEmailSentAt",
            s.activation_email_error AS "activationEmailError",
            COALESCE(NULLIF(e.total_fee, 0), NULLIF(c.fee_amount, 0), NULLIF(ac.fee_amount, 0), NULLIF(a.total_course_fee, 0), 0) AS "feeTotal",
            COALESCE(e.paid_fee, a.admission_fee_paid, 0) AS "feePaid",
            COALESCE(
              e.due_fee,
              a.fee_due,
              GREATEST(0, COALESCE(NULLIF(e.total_fee, 0), NULLIF(c.fee_amount, 0), NULLIF(ac.fee_amount, 0), NULLIF(a.total_course_fee, 0), 0) - COALESCE(e.paid_fee, a.admission_fee_paid, 0)),
              0
            ) AS "feeDue",
            COALESCE(NULLIF(s.course, ''), c.name, a.course) AS course,
            COALESCE(b.batch_name, a.batch) AS batch,
            TO_CHAR(COALESCE(a.admission_date, s.date, e.enrollment_date, s.created_at::date), 'YYYY-MM-DD') AS date
          FROM students s
          LEFT JOIN LATERAL (
            SELECT enr.*
            FROM enrollments enr
            WHERE enr.student_id = s.id AND enr.deleted_at IS NULL
            ORDER BY enr.id DESC
            LIMIT 1
          ) e ON true
          LEFT JOIN courses c ON e.course_id = c.id
          LEFT JOIN batches b ON e.batch_id = b.id
          LEFT JOIN LATERAL (
            SELECT admission_no, admission_date, course, batch, total_course_fee, admission_fee_paid, fee_due, student_deleted
            FROM admissions
            WHERE admission_no = s.admission_no
               OR (s.phone IS NOT NULL AND s.phone <> '' AND phone = s.phone)
            ORDER BY (admission_no = s.admission_no) DESC, id DESC
            LIMIT 1
          ) a ON true
          LEFT JOIN LATERAL (
            SELECT fee_amount
            FROM courses
            WHERE LOWER(TRIM(name)) = LOWER(TRIM(COALESCE(NULLIF(s.course, ''), c.name, a.course)))
            LIMIT 1
          ) ac ON true
          WHERE s.deleted_at IS NULL
            AND COALESCE(a.student_deleted, FALSE) = FALSE
          ORDER BY s.id DESC
        `
        : `
          SELECT
            s.id,
            e.id AS "enrollmentId",
            e.batch_id AS "batchId",
            'Active'::text AS "lifecycleStatus",
            s.student_id_code AS "studentId",
            CONCAT_WS(' ', s.first_name, s.last_name) AS name,
            s.first_name AS "firstName",
            s.last_name AS "lastName",
            s.email,
            s.phone,
            s.guardian_name AS guardian,
            s.guardian_phone AS "guardianPhone",
            s.address,
            TO_CHAR(s.date_of_birth, 'YYYY-MM-DD') AS "dob",
            s.gender,
            s.qualification,
            s.college,
            s.passing_year AS "passingYear",
            COALESCE(s.admission_no, a.admission_no) AS "admissionNo",
            s.enrollment_status AS status,
            s.activation_email_status AS "activationEmailStatus",
            s.activation_email_sent_at AS "activationEmailSentAt",
            s.activation_email_error AS "activationEmailError",
            COALESCE(NULLIF(e.total_fee, 0), NULLIF(c.fee_amount, 0), NULLIF(ac.fee_amount, 0), NULLIF(a.total_course_fee, 0), 0) AS "feeTotal",
            COALESCE(e.paid_fee, a.admission_fee_paid, 0) AS "feePaid",
            COALESCE(
              e.due_fee,
              a.fee_due,
              GREATEST(0, COALESCE(NULLIF(e.total_fee, 0), NULLIF(c.fee_amount, 0), NULLIF(ac.fee_amount, 0), NULLIF(a.total_course_fee, 0), 0) - COALESCE(e.paid_fee, a.admission_fee_paid, 0)),
              0
            ) AS "feeDue",
            COALESCE(NULLIF(s.course, ''), c.name, a.course) AS course,
            COALESCE(b.batch_name, a.batch) AS batch,
            TO_CHAR(COALESCE(a.admission_date, s.date, e.enrollment_date, s.created_at::date), 'YYYY-MM-DD') AS date
          FROM students s
          LEFT JOIN LATERAL (
            SELECT enr.*
            FROM enrollments enr
            WHERE enr.student_id = s.id AND enr.deleted_at IS NULL
            ORDER BY enr.id DESC
            LIMIT 1
          ) e ON true
          LEFT JOIN courses c ON e.course_id = c.id
          LEFT JOIN batches b ON e.batch_id = b.id
          LEFT JOIN LATERAL (
            SELECT admission_no, admission_date, course, batch, total_course_fee, admission_fee_paid, fee_due, student_deleted
            FROM admissions
            WHERE admission_no = s.admission_no
               OR (s.phone IS NOT NULL AND s.phone <> '' AND phone = s.phone)
            ORDER BY (admission_no = s.admission_no) DESC, id DESC
            LIMIT 1
          ) a ON true
          LEFT JOIN LATERAL (
            SELECT fee_amount
            FROM courses
            WHERE LOWER(TRIM(name)) = LOWER(TRIM(COALESCE(NULLIF(s.course, ''), c.name, a.course)))
            LIMIT 1
          ) ac ON true
          WHERE s.deleted_at IS NULL
            AND COALESCE(a.student_deleted, FALSE) = FALSE
          ORDER BY s.id DESC
        `;
      return Promise.all([
        client.query('SELECT * FROM courses ORDER BY id ASC'),
        client.query(batchQuery),
        client.query('SELECT * FROM leads WHERE deleted_at IS NULL ORDER BY id DESC'),
        client.query(admissionsQuery),
        client.query(studentsQuery),
        client.query(`
          SELECT 
            f.id, 
            f.receipt_no, 
            ${hasFeesPaid ? 'f.fees_paid' : 'f.amount AS fees_paid'},
            ${hasFeesPaid ? 'f.total_fees' : 'NULL::numeric AS total_fees'},
            f.payment_mode, 
            f.payment_date, 
            f.received_by,
            ${hasFeesPaid ? 'f.remaining_fees' : 'NULL::numeric AS remaining_fees'},
            COALESCE(s.student_id_code, f.student_id_code_snapshot) AS "studentId", 
            COALESCE(NULLIF(CONCAT_WS(' ', s.first_name, s.last_name), ''), f.student_name_snapshot) AS "studentName",
            COALESCE(c.name, f.course_snapshot) AS "course"
          FROM fee_payments f
          LEFT JOIN enrollments e ON f.enrollment_id = e.id
          LEFT JOIN students s ON e.student_id = s.id
          LEFT JOIN courses c ON e.course_id = c.id
          ORDER BY f.id DESC
        `),
        client.query('SELECT * FROM trainers ORDER BY id ASC'),
        client.query('SELECT * FROM lead_notes ORDER BY created_at DESC, id DESC').catch(() => ({ rows: [] })),
        client.query('SELECT * FROM lead_call_history ORDER BY call_time DESC, id DESC').catch(() => ({ rows: [] })),
        client.query('SELECT * FROM lead_timeline_messages ORDER BY created_at DESC, id DESC').catch(() => ({ rows: [] })),
        client.query('SELECT * FROM lead_timeline_profiles').catch(() => ({ rows: [] })),
        client.query(`
          SELECT efa.*, s.student_id_code, CONCAT_WS(' ', s.first_name, s.last_name) AS student_name, c.name AS course_name
          FROM enrollment_financial_adjustments efa
          LEFT JOIN enrollments e ON e.id = efa.enrollment_id
          LEFT JOIN students s ON s.id = COALESCE(efa.student_id, e.student_id)
          LEFT JOIN courses c ON c.id = e.course_id
          ORDER BY efa.created_at DESC, efa.id DESC
        `).catch(() => ({ rows: [] })),
        isTrainerRole
          ? (effectiveTrainerId
              ? client.query(`${DEMO_SESSION_SELECT_SQL} WHERE d.trainer_id = $1 ORDER BY d.demo_date ASC, d.id DESC`, [effectiveTrainerId]).catch(() => ({ rows: [] }))
              : Promise.resolve({ rows: [] }))
          : client.query(`${DEMO_SESSION_SELECT_SQL} ORDER BY d.demo_date ASC, d.id DESC`).catch(() => ({ rows: [] })),
        isTrainerRole
          ? (effectiveTrainerId
              ? client.query('SELECT m.*, t.name AS trainer_name, b.batch_name FROM trainer_meetings m LEFT JOIN trainers t ON m.trainer_id = t.id LEFT JOIN batches b ON m.batch_id = b.id WHERE m.trainer_id = $1 ORDER BY m.meeting_date ASC, m.id ASC', [effectiveTrainerId]).catch(() => ({ rows: [] }))
              : Promise.resolve({ rows: [] }))
          : client.query('SELECT m.*, t.name AS trainer_name, b.batch_name FROM trainer_meetings m LEFT JOIN trainers t ON m.trainer_id = t.id LEFT JOIN batches b ON m.batch_id = b.id ORDER BY m.meeting_date ASC, m.id ASC').catch(() => ({ rows: [] })),
      ]);
    };

    const [coursesRes, batchesRes, leadsRes, admissionsRes, studentsRes, feesRes, trainersRes, leadNotesRes, leadCallsRes, timelineMsgsRes, timelineProfilesRes, adjustmentsRes, demosRes, meetingsRes, studentAccountsRes] = await Promise.all([
      req.user ? withDbContext(req.user, runDashboardQueries) : runDashboardQueries(pool),
      withDbContext({ id: 0, role: 'director', trainer_id: null }, (client) =>
        client.query(
          `SELECT id, student_id, email, is_active, activated_at
           FROM crm_users
           WHERE role = 'student' AND student_id IS NOT NULL`
        )
      ).catch(() => ({ rows: [] })),
    ]).then(([dashTuple, accRes]) => [...dashTuple, accRes]);

    const dashboardAccountByStudentId = new Map();
    for (const acc of studentAccountsRes?.rows || []) {
      if (acc.student_id != null) {
        dashboardAccountByStudentId.set(Number(acc.student_id), acc);
      }
    }

    const courses = coursesRes.rows.map(r => {
      const matchStu = studentsRes.rows.filter(s => isMatchCourse(s.course, r));
      const matchAdm = admissionsRes.rows.filter(a => isMatchCourse(a.course, r) && a.status !== 'Cancelled' && a.status !== 'Rejected');
      const uniqueKeys = new Set();
      matchStu.forEach(s => uniqueKeys.add(s.admissionNo || s.phone || s.studentId || String(s.id)));
      matchAdm.forEach(a => uniqueKeys.add(a.admission_no || a.phone || a.student_name || String(a.id)));

      return {
        id: r.id,
        name: r.name,
        code: r.code,
        category: r.category,
        durationWeeks: Number(r.duration_weeks),
        fee: Number(r.fee_amount),
        description: r.description || '',
        activeStudents: uniqueKeys.size
      };
    });

    const batches = batchesRes.rows.map(r => ({
      id: r.id,
      batchCode: r.batch_code || `BATCH-${String(r.id).padStart(3, '0')}`,
      name: r.batch_name,
      course: r.course_name || 'Not Assigned',
      trainerId: r.trainer_id,
      instructor: r.trainer_name || r.instructor_name || 'Faculty',
      startDate: toISTDateStr(r.start_date) || r.start_date,
      endDate: toISTDateStr(r.end_date) || r.end_date,
      timing: r.schedule_time,
      workingDays: r.working_days || 'Mon-Fri',
      mode: r.mode || 'Classroom',
      capacity: r.max_capacity || 25,
      enrolled: r.active_enrolled_count ?? r.current_enrolled ?? 0,
      status: r.status || 'Upcoming',
      room: r.room || 'Lab 1',
      rescheduledSessions: Array.isArray(r.rescheduled_sessions) ? r.rescheduled_sessions : []
    }));

    const leadActivityMap = parseLeadActivityByLeadId(
      leadNotesRes.rows,
      leadCallsRes.rows,
      timelineMsgsRes.rows,
      timelineProfilesRes.rows
    );
    const seenLeadPhones = new Set();
    const recentLeads = [];
    for (const r of leadsRes.rows) {
      const cleanPhone = String(r.phone || '').replace(/\D/g, '').slice(-10);
      const key = cleanPhone ? `phone_${cleanPhone}` : `id_${r.id}`;
      if (!seenLeadPhones.has(key)) {
        seenLeadPhones.add(key);
        const activity = leadActivityMap.get(Number(r.id)) || { notesList: [], communications: [], callHistory: [], meta: null };
        recentLeads.push({
          id: r.id,
          name: r.full_name,
          phone: r.phone,
          email: r.email || '',
          city: r.city || '',
          qualification: r.qualification || '',
          college: r.college_university || '',
          course: r.interested_course || '',
          source: r.lead_source || 'Website',
          status: isLostLeadStatus(r.lead_status) ? 'Lost' : (r.lead_status || 'New'),
          priority: isConvertedLeadStatus(r.lead_status) ? 'Admitted' : (r.priority || 'Warm'),
          counselor: r.assigned_counsellor || 'Admissions Desk',
          nextFollowUpDate: r.next_follow_up_date || '',
          notes: r.notes || '',
          notesList: activity.notesList,
          communications: activity.communications,
          callHistory: activity.callHistory,
          timelineProfile: activity.meta,
          urgency: activity.meta?.urgency || mapUrgencyFromPriority(r.priority),
          category: activity.meta?.category || 'Course Inquiry',
          communicationChannel: activity.meta?.channel || activity.meta?.communicationChannel || 'WhatsApp',
          createdAt: r.created_date || new Date().toISOString().split('T')[0]
        });
      }
    }

    const admissions = admissionsRes.rows.map(r => ({
      id: r.id,
      admissionNo: r.admission_no,
      applicationNo: r.application_no,
      studentName: r.student_name,
      phone: r.phone,
      email: r.email,
      guardianName: r.guardian_name,
      guardianPhone: r.guardian_phone,
      address: r.address,
      course: r.course,
      batch: r.batch,
      duration: r.duration,
      admissionDate: r.admission_date,
      totalCourseFee: Number(r.total_course_fee),
      discount: Number(r.discount),
      discountReason: r.discount_reason,
      netFee: Number(r.net_fee),
      admissionFeePaid: Number(r.admission_fee_paid),
      feeDue: (r.lifecycle_status || 'Active') === 'Dropped' ? 0 : Number(r.fee_due),
      paymentPlan: r.payment_plan,
      status: r.status,
      counselor: r.counselor,
      notes: r.notes,
      enrollmentId: r.enrollment_id || null,
      lifecycleStatus: r.lifecycle_status || 'Active',
      withdrawalDate: r.withdrawal_date || null,
      withdrawalReason: r.withdrawal_reason || null,
      withdrawalRemarks: r.withdrawal_remarks || null,
      policyAdjustedDue: r.policy_adjusted_due != null ? Number(r.policy_adjusted_due) : null
    }));

    const students = studentsRes.rows.map(s => {
      const isDropped = (s.lifecycleStatus || 'Active') === 'Dropped';
      const effectiveDue = isDropped ? 0 : Number(s.feeDue || 0);
      const acc = dashboardAccountByStudentId.get(Number(s.id)) || null;
      const accountStatus = acc
        ? (acc.is_active ? 'Active' : 'Pending Activation')
        : 'Not Created';
      const rawEmailStatus = String(s.activationEmailStatus || '').trim().toLowerCase();
      const emailStatus =
        rawEmailStatus === 'sent'
          ? 'Sent'
          : rawEmailStatus === 'failed'
            ? 'Failed'
            : rawEmailStatus === 'skipped'
              ? 'Skipped'
              : acc
                ? 'Pending'
                : 'Not Sent';

      return {
        ...s,
        accountStatus,
        emailStatus,
        activationDate: acc?.activated_at || null,
        feeDue: effectiveDue,
        feeStatus:
          isDropped
            ? 'Dropped'
            : Number(s.feeTotal) === 0
              ? 'Not Enrolled'
              : effectiveDue === 0
                ? 'Paid'
                : Number(s.feePaid) > 0
                  ? 'Partial'
                  : 'Overdue'
      };
    });

    const feeTransactions = feesRes.rows.map(f => ({
      id: f.id,
      receiptNo: f.receipt_no,
      studentName: f.studentName || 'Registered Student',
      studentId: f.studentId || 'STU',
      course: f.course || 'Tuition Fee',
      amount: Number(f.fees_paid),
      feesPaid: Number(f.fees_paid),
      totalFees: f.total_fees !== null && f.total_fees !== undefined ? Number(f.total_fees) : null,
      mode: f.payment_mode,
      date: f.payment_date,
      collectedBy: f.received_by || 'Finance Desk',
      remainingFees: f.remaining_fees !== null && f.remaining_fees !== undefined ? Number(f.remaining_fees) : null,
      status: 'Success'
    }));

    const trainers = trainersRes.rows.map(t => ({
      id: t.id,
      employeeId: t.employee_id,
      name: t.name,
      role: t.role,
      department: t.department,
      phone: t.phone,
      email: t.email,
      qualification: t.qualification,
      experience: t.experience,
      status: t.status,
      bio: t.bio,
      skills: Array.isArray(t.skills) ? t.skills : [],
      assignedCourses: Array.isArray(t.assigned_courses) ? t.assigned_courses : [],
      assignedBatches: Array.isArray(t.assigned_batches) ? t.assigned_batches : [],
      schedule: Array.isArray(t.schedule) ? t.schedule : [],
      joiningDate: t.joining_date
    }));

    const financialAdjustments = (adjustmentsRes?.rows || []).map(a => ({
      id: a.id,
      enrollmentId: a.enrollment_id,
      studentId: a.student_id_code || 'STU',
      studentNumericId: a.student_id || null,
      studentName: a.student_name || 'Registered Student',
      course: a.course_name || 'Course',
      entryType: a.entry_type,
      amount: Number(a.amount || 0),
      previousDue: Number(a.previous_due || 0),
      adjustedDue: Number(a.adjusted_due || 0),
      paymentMode: a.payment_mode || null,
      referenceNo: a.reference_no || null,
      reason: a.reason || '',
      notes: a.notes || '',
      createdByName: a.created_by_name || 'Director',
      createdAt: a.created_at,
    }));

    const totalRevenue = students.reduce((acc, s) => acc + Number(s.feePaid || 0), 0);
    const totalPending = students
      .filter(s => !['Dropped', 'Completed'].includes(s.lifecycleStatus))
      .reduce((acc, s) => acc + Number(s.feeDue || 0), 0);

    const demos = (demosRes?.rows || []).map(formatDemoSessionRow).filter(Boolean);
    const meetings = (meetingsRes?.rows || []).map(formatTrainerMeetingRow).filter(Boolean);
    const currentTrainerProfile = effectiveTrainerId
      ? trainers.find(t => Number(t.id) === Number(effectiveTrainerId)) || null
      : null;
    const currentTrainerNameLower = (currentTrainerProfile?.name || req.user?.name || '').trim().toLowerCase();
    const currentTrainerAssignedBatchSet = new Set(
      (Array.isArray(currentTrainerProfile?.assignedBatches) ? currentTrainerProfile.assignedBatches : [])
        .map(n => String(n || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const currentTrainerAssignedCourses = Array.isArray(currentTrainerProfile?.assignedCourses)
      ? currentTrainerProfile.assignedCourses.filter(Boolean)
      : [];

    const scopedBatches = isTrainerRole
      ? batches.filter((b) => {
          const isTrainerBatch =
            (effectiveTrainerId && b.trainerId != null && Number(b.trainerId) === Number(effectiveTrainerId)) ||
            (b.name && currentTrainerAssignedBatchSet.has(String(b.name).trim().toLowerCase())) ||
            Boolean(currentTrainerNameLower && (b.instructor || '').trim().toLowerCase() === currentTrainerNameLower);
          if (!isTrainerBatch) return false;

          if (currentTrainerAssignedCourses.length > 0 && b.course) {
            return currentTrainerAssignedCourses.some((ac) => isMatchCourse(ac, { name: b.course }));
          }
          return true;
        })
      : batches;

    const scopedBatchIds = new Set(scopedBatches.map(b => Number(b.id)).filter(Boolean));
    const scopedBatchNames = new Set(scopedBatches.map(b => (b.name || '').trim().toLowerCase()).filter(Boolean));

    const scopedStudents = isTrainerRole
      ? students
          .filter((s) => {
            if (s.batchId != null && scopedBatchIds.has(Number(s.batchId))) return true;
            const sBatch = (s.batch || '').trim().toLowerCase();
            return Boolean(sBatch && scopedBatchNames.has(sBatch));
          })
          .map((s) => ({
            ...s,
            feeTotal: 0,
            feePaid: 0,
            feeDue: 0,
            feeStatus: 'Active',
          }))
      : students;

    const scopedCourses = isTrainerRole
      ? courses.filter((c) => {
          const assigned = Array.isArray(currentTrainerProfile?.assignedCourses)
            ? currentTrainerProfile.assignedCourses
            : [];
          if (assigned.some((ac) => isMatchCourse(ac, c))) return true;
          return scopedBatches.some((b) => isMatchCourse(b.course, c));
        })
      : courses;

    const totalStudents = scopedStudents.length;
    const scopedLeads = isTrainerRole ? [] : recentLeads;
    const scopedAdmissions = isTrainerRole ? [] : admissions;
    const scopedFeeTransactions = isTrainerRole ? [] : feeTransactions;
    const scopedFinancialAdjustments = req.user?.role === 'director' ? financialAdjustments : [];
    const totalLeads = scopedLeads.length;
    const totalAdmissions = scopedAdmissions.length;
    const convRate = (totalLeads + totalAdmissions) > 0 ? `${Math.round((totalAdmissions / (totalLeads + totalAdmissions)) * 100)}%` : '0%';
    const scopedRevenue = isTrainerRole ? 0 : totalRevenue;
    const scopedPending = isTrainerRole ? 0 : totalPending;
    const collectionRate = (scopedRevenue + scopedPending > 0)
      ? `${Math.round((scopedRevenue / (scopedRevenue + scopedPending)) * 100)}%`
      : '100%';

    const stats = {
      totalStudents,
      activeStudentsGrowth: totalStudents > 0 ? `+${totalStudents}` : '0%',
      newLeadsThisMonth: totalLeads,
      leadConversionRate: convRate,
      confirmedAdmissions: totalAdmissions,
      activeCourses: scopedCourses.length,
      activeBatches: scopedBatches.length,
      monthlyRevenue: scopedRevenue,
      revenueGrowth: scopedRevenue > 0 ? '+100%' : '0%',
      pendingFees: scopedPending,
      attendanceAverage: '100%',
      feeCollectionRate: collectionRate
    };

    return res.json({
      success: true,
      currentTrainerId: effectiveTrainerId,
      stats,
      batches: scopedBatches,
      courses: scopedCourses,
      recentLeads: scopedLeads,
      trainers,
      admissions: scopedAdmissions,
      students: scopedStudents,
      demos,
      meetings,
      feeTransactions: scopedFeeTransactions,
      financialAdjustments: scopedFinancialAdjustments,
      revenueTimeline: []
    });
  } catch (error) {
    console.error('Error fetching dashboard stats from PostgreSQL:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==========================================
// Leads Endpoints (PostgreSQL)
// ==========================================
app.get('/api/leads', async (req, res) => {
  try {
    await cleanupDuplicateLeads(req);
    await syncDueFollowUpLeadStatuses(req);
    await ensureTimelineTables().catch(() => false);
    const [result, notesRes, callsRes, timelineMsgsRes, timelineProfilesRes] = await Promise.all([
      dbQuery(req, 'SELECT * FROM leads WHERE deleted_at IS NULL ORDER BY id DESC'),
      dbQuery(req, 'SELECT * FROM lead_notes ORDER BY created_at DESC, id DESC').catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_call_history ORDER BY call_time DESC, id DESC').catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_timeline_messages ORDER BY created_at DESC, id DESC').catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_timeline_profiles').catch(() => ({ rows: [] })),
    ]);
    const leadActivityMap = parseLeadActivityByLeadId(
      notesRes.rows,
      callsRes.rows,
      timelineMsgsRes.rows,
      timelineProfilesRes.rows
    );
    const seenPhones = new Set();
    const leads = [];
    for (const r of result.rows) {
      const cleanPhone = String(r.phone || '').replace(/\D/g, '').slice(-10);
      const key = cleanPhone ? `phone_${cleanPhone}` : `id_${r.id}`;
      if (!seenPhones.has(key)) {
        seenPhones.add(key);
        const activity = leadActivityMap.get(Number(r.id)) || { notesList: [], communications: [], callHistory: [], meta: null };
        leads.push({
          id: r.id,
          name: r.full_name,
          phone: r.phone,
          email: r.email || '',
          city: r.city || '',
          qualification: r.qualification || '',
          college: r.college_university || '',
          course: r.interested_course || '',
          source: r.lead_source || 'Website',
          status: isLostLeadStatus(r.lead_status) ? 'Lost' : (r.lead_status || 'New'),
          priority: isConvertedLeadStatus(r.lead_status) ? 'Admitted' : (r.priority || 'Warm'),
          counselor: r.assigned_counsellor || 'Admissions Desk',
          nextFollowUpDate: r.next_follow_up_date || '',
          notes: r.notes || '',
          notesList: activity.notesList,
          communications: activity.communications,
          callHistory: activity.callHistory,
          timelineProfile: activity.meta,
          urgency: activity.meta?.urgency || mapUrgencyFromPriority(r.priority),
          category: activity.meta?.category || 'Course Inquiry',
          communicationChannel: activity.meta?.channel || activity.meta?.communicationChannel || 'WhatsApp',
          createdAt: r.created_date
        });
      }
    }
    res.json({ success: true, data: leads });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/leads', async (req, res) => {
  let isStaff = false;
  if (req.cookies?.crm_sid) {
    await new Promise((resolve) => {
      requireAuth(
        req,
        { status: () => ({ json: () => resolve() }) },
        () =>
          requireCsrf(
            req,
            { status: () => ({ json: () => resolve() }) },
            () => {
              if (req.user && ['director', 'counselor'].includes(req.user.role)) {
                isStaff = true;
              }
              resolve();
            }
          )
      );
    });
  }

  if (!isStaff && process.env.ENABLE_CAPTCHA === 'true') {
    const turnstileToken = req.body?.turnstileToken;
    if (!turnstileToken || typeof turnstileToken !== 'string') {
      return res.status(400).json({ success: false, error: 'CAPTCHA verification is required' });
    }
    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: process.env.TURNSTILE_SECRET_KEY || '',
        response: turnstileToken,
        remoteip: req.ip || '',
      }),
    });
    const verifyData = await verifyRes.json();
    if (!verifyData?.success) {
      return res.status(400).json({ success: false, error: 'CAPTCHA verification failed' });
    }
  }

  const name = String(req.body?.name || '').trim().slice(0, 120);
  const phone = String(req.body?.phone || '').trim().slice(0, 25);
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 150);
  const city = String(req.body?.city || '').trim().slice(0, 100);
  const qualification = String(req.body?.qualification || '').trim().slice(0, 100);
  const college = String(req.body?.college || '').trim().slice(0, 150);
  const course = String(req.body?.course || '').trim().slice(0, 150);
  const notes = String(req.body?.notes || '').trim().slice(0, 2000);

  const source = isStaff ? String(req.body?.source || 'Website').slice(0, 50) : 'QR Code (Campus Reception)';
  const counselor = isStaff ? String(req.body?.counselor || 'Admissions Desk').slice(0, 100) : 'Admissions Desk';
  const rawStatus = isStaff ? String(req.body?.status || 'New').slice(0, 50) : 'New';
  const priority = isStaff ? String(req.body?.priority || 'Warm').slice(0, 20) : 'Warm';
  const rawFollowUpDate = typeof req.body?.nextFollowUpDate === 'string'
    ? req.body.nextFollowUpDate.trim()
    : req.body?.nextFollowUpDate;
  const nextFollowUpDate = isStaff
    ? (rawFollowUpDate || getAutoFollowUpDateTime(priority))
    : getAutoFollowUpDateTime('Warm');
  const createFollowUpYmd = toISTDateStr(nextFollowUpDate);
  const status = (!isConvertedLeadStatus(rawStatus) && !isTerminalLeadStatus(rawStatus) && createFollowUpYmd && createFollowUpYmd <= getTodayISTDateStr())
    ? 'Follow-up Required'
    : rawStatus;

  if (!name || !phone || !email) {
    return res.status(400).json({ success: false, error: 'Name, Phone, and Email are required' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ success: false, error: 'Please enter a valid email address' });
  }

  try {
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const cleanEmail = email.toLowerCase();

    if (cleanPhone || cleanEmail) {
      let dupSql = '';
      let dupParams = [];
      if (cleanPhone && cleanEmail) {
        dupSql = `SELECT * FROM leads
                  WHERE deleted_at IS NULL
                    AND (RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1
                         OR LOWER(TRIM(COALESCE(email, ''))) = $2)
                  ORDER BY id DESC LIMIT 1`;
        dupParams = [cleanPhone, cleanEmail];
      } else if (cleanPhone) {
        dupSql = `SELECT * FROM leads
                  WHERE deleted_at IS NULL
                    AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1
                  ORDER BY id DESC LIMIT 1`;
        dupParams = [cleanPhone];
      } else {
        dupSql = `SELECT * FROM leads
                  WHERE deleted_at IS NULL
                    AND LOWER(TRIM(COALESCE(email, ''))) = $1
                  ORDER BY id DESC LIMIT 1`;
        dupParams = [cleanEmail];
      }

      const existing = await dbQuery(req, dupSql, dupParams);

      if (existing && existing.rows && existing.rows.length > 0) {
        if (!isStaff) {
          return res.status(409).json({
            success: false,
            duplicate: true,
            error: 'An inquiry with this mobile number or email has already been submitted. Our admissions team will reach out to you shortly.',
          });
        }
        const r = existing.rows[0];
        const existingPhone10 = String(r.phone || '').replace(/\D/g, '').slice(-10);
        const existingEmail = String(r.email || '').trim().toLowerCase();
        const phoneMatched = Boolean(cleanPhone && existingPhone10 === cleanPhone);
        const emailMatched = Boolean(cleanEmail && existingEmail === cleanEmail);
        const matchedFields = [
          phoneMatched ? 'mobile number' : null,
          emailMatched ? 'email' : null,
        ].filter(Boolean).join(' and ');

        return res.status(409).json({
          success: false,
          duplicate: true,
          phoneMatched,
          emailMatched,
          error: `Duplicate lead detected: ${matchedFields} already exists (${r.full_name}).`,
          lead: {
            id: r.id,
            name: r.full_name,
            phone: r.phone,
            email: r.email,
            city: r.city,
            qualification: r.qualification,
            college: r.college_university,
            course: r.interested_course,
            source: r.lead_source,
            status: r.lead_status,
            priority: r.priority,
            counselor: r.assigned_counsellor,
            nextFollowUpDate: r.next_follow_up_date,
            notes: r.notes,
            createdAt: r.created_date,
          },
        });
      }
    }

    const result = await dbQuery(
      req,
      `INSERT INTO leads (full_name, phone, email, city, qualification, college_university, interested_course, lead_source, assigned_counsellor, lead_status, priority, next_follow_up_date, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [name, phone, email, city, qualification, college, course, source, counselor, status, priority, nextFollowUpDate, notes]
    );

    const r = result.rows[0];
    try {
      const leadMeta = {
        leadId: r.id,
        leadName: r.full_name,
        phone: r.phone,
        course: r.interested_course || '',
        counselor: r.assigned_counsellor || '',
      };
      await createNotification({
        type: 'lead',
        title: `New lead received: ${r.full_name}`,
        description: `${r.interested_course || 'Program Inquiry'} via ${r.lead_source || 'Website'}${r.phone ? ` • ${r.phone}` : ''}`,
        category: 'Leads & Admissions',
        related_id: r.id,
        entity_type: 'lead',
        event_key: `lead_received:${r.id}`,
        metadata: leadMeta,
      });
      if (isValidEmployeeAssignee(r.assigned_counsellor)) {
        await createNotification({
          type: 'lead',
          title: `New lead assigned: ${r.full_name}`,
          description: `Assigned to ${r.assigned_counsellor}${r.interested_course ? ` for ${r.interested_course}` : ''}.`,
          category: 'Leads & Admissions',
          related_id: r.id,
          entity_type: 'lead',
          event_key: `lead_assigned:${r.id}:${r.assigned_counsellor.trim().toLowerCase()}`,
          metadata: leadMeta,
        });
      }
      if (r.next_follow_up_date) {
        await checkLeadFollowUpNotification(r);
      }
    } catch (notifErr) {
      console.warn('Lead creation notification warning:', notifErr.message);
    }

    let initialCommunications = [];
    if (r?.email) {
      try {
        const ackRes = await sendLeadAcknowledgementEmail({
          toEmail: r.email,
          leadName: r.full_name,
          course: r.interested_course,
          source: r.lead_source,
          leadId: r.id,
        });
        if (ackRes?.sent) {
          console.log(`✉️ Brevo lead acknowledgement sent to ${r.email} (messageId: ${ackRes.messageId || 'n/a'})`);
          try {
            await ensureTimelineTables().catch(() => false);
            const welcomeSubject = `Welcome to EduPulse Academy${r.interested_course ? ` — ${r.interested_course}` : ''}`;
            const welcomeMsg = `Welcome email sent to ${r.full_name || 'Student'} (${r.email})${
              r.interested_course ? ` for ${r.interested_course}` : ''
            }.`;
            const timelineIns = await dbQuery(
              req,
              `INSERT INTO lead_timeline_messages (
                 lead_id, direction, channel, subject, message, category, urgency,
                 sender_name, sender_email, recipient_name, recipient_email, template_id,
                 email_delivered, delivery_provider, delivery_message_id
               )
               VALUES ($1, 'sent', 'Email', $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11, $12)
               RETURNING *`,
              [
                r.id,
                welcomeSubject.slice(0, 255),
                welcomeMsg,
                'Welcome Email',
                mapUrgencyFromPriority(r.priority),
                process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk',
                process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM_EMAIL || '',
                r.full_name || '',
                r.email,
                'auto_welcome_email',
                ackRes.provider || 'brevo',
                ackRes.messageId || null,
              ]
            );
            if (timelineIns?.rows?.[0]) {
              initialCommunications.push(formatTimelineMessageRow(timelineIns.rows[0]));
            }
          } catch (timelineErr) {
            console.warn('Lead welcome timeline log warning:', timelineErr.message);
          }
        } else if (!ackRes?.skipped) {
          console.warn(`⚠️ Brevo lead acknowledgement failed for ${r.email}: ${ackRes?.error || 'unknown error'}`);
        }
      } catch (emailErr) {
        console.warn('Lead acknowledgement email warning:', emailErr.message);
      }
    }

    // Auto-send WhatsApp welcome message immediately when a new lead is added
    getWhatsAppModule()
      .then((wa) => wa?.sendNewLeadWelcome?.(r.phone, r.full_name, r.interested_course))
      .catch(() => null);

    if (!isStaff) {
      return res.status(201).json({ success: true, message: 'Inquiry submitted successfully' });
    }

    return res.status(201).json({
      success: true,
      lead: {
        id: r.id,
        name: r.full_name,
        phone: r.phone,
        email: r.email,
        city: r.city,
        qualification: r.qualification,
        college: r.college_university,
        course: r.interested_course,
        source: r.lead_source,
        status: r.lead_status,
        priority: r.priority,
        counselor: r.assigned_counsellor,
        nextFollowUpDate: r.next_follow_up_date,
        notes: r.notes,
        communications: initialCommunications,
        createdAt: r.created_date,
      },
    });
  } catch (err) {
    console.warn('PostgreSQL unavailable for POST /api/leads (using local fallback):', err.message);
    const fallbackLead = {
      id: Date.now(),
      name,
      phone,
      email,
      city,
      qualification,
      college,
      course,
      source,
      status,
      priority,
      counselor,
      nextFollowUpDate: nextFollowUpDate || '',
      notes,
      createdAt: new Date().toISOString().split('T')[0],
    };

    // Still send WhatsApp welcome message even if PostgreSQL is offline
    getWhatsAppModule()
      .then((wa) => wa?.sendNewLeadWelcome?.(phone, name, course))
      .catch(() => null);

    if (!isStaff) {
      return res.status(201).json({ success: true, fallback: true, message: 'Inquiry submitted successfully' });
    }

    return res.status(201).json({
      success: true,
      fallback: true,
      lead: fallbackLead,
    });
  }
});

app.put('/api/leads/:id', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    const { name, phone, email, city, qualification, college, course, source, counselor, status, priority, nextFollowUpDate, notes } = req.body;

    const prevRes = await dbQuery(req, 'SELECT * FROM leads WHERE id = $1', [leadId]);
    const oldLead = prevRes.rows[0];
    if (!oldLead) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const oldWasConverted = isConvertedLeadStatus(oldLead.lead_status);
    if (oldWasConverted && status !== undefined && status !== null && !isConvertedLeadStatus(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status of a confirmed admission lead cannot be changed manually. Delete the admission to mark it as Lost.'
      });
    }

    const effectiveIncomingFollowUp = nextFollowUpDate !== undefined ? nextFollowUpDate : oldLead.next_follow_up_date;
    const incomingFollowUpYmd = toISTDateStr(effectiveIncomingFollowUp);
    const todayYmd = getTodayISTDateStr();
    const effectiveIncomingStatus = status !== undefined && status !== null ? status : oldLead.lead_status;
    const shouldAutoRequireFollowUp =
      !oldWasConverted &&
      !isConvertedLeadStatus(effectiveIncomingStatus) &&
      !isTerminalLeadStatus(effectiveIncomingStatus) &&
      Boolean(incomingFollowUpYmd && incomingFollowUpYmd <= todayYmd);

    const statusToSave = shouldAutoRequireFollowUp
      ? 'Follow-up Required'
      : (oldWasConverted ? oldLead.lead_status : (status ?? null));
    const priorityToSave = oldWasConverted ? 'Admitted' : priority;

    const result = await dbQuery(req, 
      `UPDATE leads SET
        full_name = COALESCE($1, full_name),
        phone = COALESCE($2, phone),
        email = COALESCE($3, email),
        city = COALESCE($4, city),
        qualification = COALESCE($5, qualification),
        college_university = COALESCE($6, college_university),
        interested_course = COALESCE($7, interested_course),
        lead_source = COALESCE($8, lead_source),
        assigned_counsellor = COALESCE($9, assigned_counsellor),
        lead_status = COALESCE($10, lead_status),
        priority = COALESCE($11, priority),
        priority_updated_at = CASE
          WHEN $11 IS NOT NULL AND LOWER(TRIM($11)) <> LOWER(TRIM(COALESCE(priority, ''))) THEN NOW()
          ELSE priority_updated_at
        END,
        next_follow_up_date = CASE
          WHEN $10 IS NOT NULL AND LOWER(TRIM($10)) IN ('lead confirmed (admitted)', 'admitted', 'converted') THEN NULL
          ELSE COALESCE($12, next_follow_up_date)
        END,
        notes = COALESCE($13, notes)
       WHERE id = $14
       RETURNING *`,
      [name, phone, email, city, qualification, college, course, source, counselor, statusToSave, priorityToSave, nextFollowUpDate || null, notes, leadId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }
    const updatedLead = result.rows[0];
    try {
      const leadMeta = {
        leadId: updatedLead.id,
        leadName: updatedLead.full_name,
        phone: updatedLead.phone,
        course: updatedLead.interested_course || '',
        counselor: updatedLead.assigned_counsellor || '',
      };
      const oldCounselor = String(oldLead.assigned_counsellor || '').trim();
      const newCounselor = String(updatedLead.assigned_counsellor || '').trim();
      if (newCounselor.toLowerCase() !== oldCounselor.toLowerCase() && isValidEmployeeAssignee(newCounselor)) {
        await createNotification({
          type: 'lead',
          title: `New lead assigned: ${updatedLead.full_name}`,
          description: `Lead assigned to ${newCounselor}${updatedLead.interested_course ? ` (${updatedLead.interested_course})` : ''}.`,
          category: 'Leads & Admissions',
          related_id: updatedLead.id,
          entity_type: 'lead',
          metadata: leadMeta,
        });
      }
      const wasConverted = isConvertedLeadStatus(oldLead.lead_status);
      const isNowConverted = isConvertedLeadStatus(updatedLead.lead_status);
      if (!wasConverted && isNowConverted) {
        await dbQuery(req, 'UPDATE leads SET converted_at = COALESCE(converted_at, now()) WHERE id = $1', [updatedLead.id]).catch(() => null);
        await createNotification({
          type: 'admission',
          title: `Lead converted into admission: ${updatedLead.full_name}`,
          description: `${updatedLead.interested_course || 'Program'} inquiry converted to admission.`,
          category: 'Leads & Admissions',
          related_id: updatedLead.id,
          entity_type: 'lead',
          event_key: `lead_converted:${updatedLead.id}`,
          metadata: leadMeta,
        });
      } else {
        const oldFollowUp = toISTDateStr(oldLead.next_follow_up_date);
        const newFollowUp = toISTDateStr(updatedLead.next_follow_up_date);
        if (newFollowUp && newFollowUp !== oldFollowUp && !isTerminalLeadStatus(updatedLead.lead_status)) {
          await checkLeadFollowUpNotification(updatedLead);
        }
      }
    } catch (notifErr) {
      console.warn('Lead update notification warning:', notifErr.message);
    }

    res.json({ success: true, lead: updatedLead });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// Recycle Bin: list soft-deleted leads
// Recycle Bin: list soft-deleted leads (auto-purge > 30 days)
app.get('/api/leads/recycle-bin', async (req, res) => {
  try {
    // 1) Auto-purge leads deleted more than 30 days ago
    const purged = await dbQuery(
      req,
      `DELETE FROM leads
       WHERE deleted_at IS NOT NULL
         AND deleted_at < NOW() - INTERVAL '30 days'
       RETURNING id`
    );
    if (purged.rowCount > 0) {
      await recordAudit(pool, {
        actor: req.user || { id: null, email: 'system', role: 'system' },
        action: 'leads_auto_purged_after_30_days',
        entityType: 'leads',
        changes: { purgedCount: purged.rowCount, ids: purged.rows.map(r => r.id) },
        req,
      });
    }

    // 2) Return what's left
    const result = await dbQuery(
      req,
      `SELECT l.*, u.name AS deleted_by_name, u.email AS deleted_by_email
       FROM leads l
       LEFT JOIN crm_users u ON l.deleted_by = u.id
       WHERE l.deleted_at IS NOT NULL
       ORDER BY l.deleted_at DESC, l.id DESC`
    );
    const leads = result.rows.map(r => {
      // how many days until auto-purge
      const deletedAtMs = new Date(r.deleted_at).getTime();
      const daysRemaining = Math.max(
        0,
        30 - Math.floor((Date.now() - deletedAtMs) / (24 * 60 * 60 * 1000))
      );
      return {
        id: r.id,
        name: r.full_name,
        phone: r.phone,
        email: r.email || '',
        city: r.city || '',
        qualification: r.qualification || '',
        college: r.college_university || '',
        course: r.interested_course || '',
        source: r.lead_source || 'Website',
        status: r.lead_status || 'New',
        priority: r.priority || 'Warm',
        counselor: r.assigned_counsellor || 'Admissions Desk',
        nextFollowUpDate: r.next_follow_up_date || '',
        notes: r.notes || '',
        createdAt: r.created_date,
        deletedAt: r.deleted_at,
        deletedBy: r.deleted_by,
        deletedByName: r.deleted_by_name || r.deleted_by_email || 'Staff',
        daysRemaining, // ⬅️ new field for UI
      };
    });
    res.json({ success: true, data: leads });
  } catch (err) {
    console.error('Recycle bin fetch error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to load recycle bin' });
  }
});

app.post('/api/leads/:id/restore', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    if (!Number.isInteger(leadId) || leadId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid lead ID' });
    }
    const result = await dbQuery(
      req,
      `UPDATE leads
       SET deleted_at = NULL, deleted_by = NULL
       WHERE id = $1 AND deleted_at IS NOT NULL
       RETURNING *`,
      [leadId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Deleted lead not found' });
    }
    const r = result.rows[0];
    await recordAudit(pool, {
      actor: req.user,
      action: 'lead_restored',
      entityType: 'leads',
      entityId: leadId,
      req,
    });
    res.json({
      success: true,
      lead: {
        id: r.id,
        name: r.full_name,
        phone: r.phone,
        email: r.email || '',
        city: r.city || '',
        qualification: r.qualification || '',
        college: r.college_university || '',
        course: r.interested_course || '',
        source: r.lead_source || 'Website',
        status: r.lead_status || 'New',
        priority: r.priority || 'Warm',
        counselor: r.assigned_counsellor || 'Admissions Desk',
        nextFollowUpDate: r.next_follow_up_date || '',
        notes: r.notes || '',
        notesList: [],
        communications: [],
        callHistory: [],
        createdAt: r.created_date,
      },
    });
  } catch (err) {
    console.error('Lead restore error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to restore lead' });
  }
});

app.delete('/api/leads/recycle-bin/empty', async (req, res) => {
  try {
    const result = await dbQuery(req, 'DELETE FROM leads WHERE deleted_at IS NOT NULL RETURNING id');
    await recordAudit(pool, {
      actor: req.user,
      action: 'leads_recycle_bin_emptied',
      entityType: 'leads',
      changes: { deletedCount: result.rowCount || 0 },
      req,
    });
    res.json({ success: true, deletedCount: result.rowCount || 0 });
  } catch (err) {
    console.error('Empty recycle bin error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to empty recycle bin' });
  }
});

app.delete('/api/leads/:id/permanent', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    if (!Number.isInteger(leadId) || leadId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid lead ID' });
    }
    const result = await dbQuery(req, 'DELETE FROM leads WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id', [leadId]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Lead not found in recycle bin' });
    }
    await recordAudit(pool, {
      actor: req.user,
      action: 'lead_permanently_deleted',
      entityType: 'leads',
      entityId: leadId,
      req,
    });
    res.json({ success: true, message: 'Lead permanently deleted' });
  } catch (err) {
    console.error('Permanent lead delete error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to permanently delete lead' });
  }
});

app.delete('/api/leads/:id', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    if (!Number.isInteger(leadId) || leadId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid lead ID' });
    }
    const result = await dbQuery(
      req,
      `UPDATE leads
       SET deleted_at = NOW(), deleted_by = $2
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id`,
      [leadId, req.user?.id || null]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Lead not found' });
    }
    await recordAudit(pool, {
      actor: req.user,
      action: 'lead_soft_deleted',
      entityType: 'leads',
      entityId: leadId,
      req,
    });
    res.json({ success: true, message: 'Lead moved to Recycle Bin' });
  } catch (err) {
    console.error('Lead soft-delete error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to move lead to Recycle Bin' });
  }
});

app.delete('/api/leads/by-phone/:phone', async (req, res) => {
  try {
    const cleanPhone = String(req.params.phone || '').replace(/\D/g, '').slice(-10);
    if (cleanPhone) {
      await dbQuery(
        req,
        `UPDATE leads
         SET deleted_at = NOW(), deleted_by = $2
         WHERE deleted_at IS NULL
           AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1`,
        [cleanPhone, req.user?.id || null]
      );
      await recordAudit(pool, {
        actor: req.user,
        action: 'lead_soft_deleted_by_phone',
        entityType: 'leads',
        changes: { phoneLast4: cleanPhone.slice(-4) },
        req,
      });
    }
    res.json({ success: true, message: 'Lead moved to Recycle Bin' });
  } catch (err) {
    console.error('Lead delete by phone error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to move lead to Recycle Bin' });
  }
});

function parseSafeFollowUpDate(raw) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str || /^#+$/.test(str)) return null;

  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(.*))?$/);
  if (dmyMatch) {
    const [, dd, mm, yyyy, timePart] = dmyMatch;
    const isoCandidate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}${timePart ? ' ' + timePart : ''}`;
    const d = new Date(isoCandidate);
    if (!isNaN(d.getTime())) return d.toISOString();
  }

  const d = new Date(str);
  if (!isNaN(d.getTime())) return d.toISOString();
  return null;
}

app.post('/api/leads/bulk', async (req, res) => {
  try {
    const { leads: incomingLeads } = req.body;
    if (!Array.isArray(incomingLeads)) {
      return res.status(400).json({ success: false, message: 'Expected an array of leads' });
    }

    const added = [];
    const errors = [];
    for (const lead of incomingLeads) {
      if (!lead || !lead.name || !lead.phone) continue;
      const cleanEmail = String(lead.email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        errors.push({ name: lead.name, error: 'A valid email address is required' });
        continue;
      }
      try {
        const cleanPhone = String(lead.phone).replace(/\D/g, '').slice(-10);
        if (cleanPhone.length >= 10 || cleanEmail) {
          let existing;
          if (cleanPhone.length >= 10 && cleanEmail) {
            existing = await dbQuery(
              req,
              `SELECT * FROM leads
               WHERE deleted_at IS NULL
                 AND (RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1
                      OR LOWER(TRIM(COALESCE(email, ''))) = $2)
               ORDER BY id DESC LIMIT 1`,
              [cleanPhone, cleanEmail]
            );
          } else if (cleanPhone.length >= 10) {
            existing = await dbQuery(
              req,
              `SELECT * FROM leads
               WHERE deleted_at IS NULL
                 AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1
               ORDER BY id DESC LIMIT 1`,
              [cleanPhone]
            );
          } else {
            existing = await dbQuery(
              req,
              `SELECT * FROM leads
               WHERE deleted_at IS NULL
                 AND LOWER(TRIM(COALESCE(email, ''))) = $1
               ORDER BY id DESC LIMIT 1`,
              [cleanEmail]
            );
          }
          if (existing.rows.length > 0) {
            const r = existing.rows[0];
            added.push({
              id: r.id,
              name: r.full_name,
              phone: r.phone,
              email: r.email || '',
              city: r.city || '',
              qualification: r.qualification || '',
              college: r.college_university || '',
              course: r.interested_course || '',
              source: r.lead_source || 'Website',
              status: r.lead_status || 'New',
              priority: r.priority || 'Warm',
              counselor: r.assigned_counsellor || 'Admissions Desk',
              nextFollowUpDate: r.next_follow_up_date || '',
              notes: r.notes || '',
              notesList: [],
              callHistory: [],
              createdAt: r.created_date || new Date().toISOString().split('T')[0]
            });
            continue;
          }
        }

        const safeFollowUp = parseSafeFollowUpDate(lead.nextFollowUpDate);
        const result = await dbQuery(req, 
          `INSERT INTO leads (full_name, phone, email, city, qualification, college_university, interested_course, lead_source, assigned_counsellor, lead_status, priority, next_follow_up_date, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           RETURNING *`,
          [
            String(lead.name).trim(),
            String(lead.phone).trim().slice(0, 25),
            cleanEmail.slice(0, 150),
            String(lead.city || '').trim().slice(0, 100),
            String(lead.qualification || '').trim().slice(0, 100),
            String(lead.college || '').trim().slice(0, 150),
            String(lead.course || '').trim().slice(0, 150),
            String(lead.source || 'Website').trim().slice(0, 50),
            String(lead.counselor || 'Admissions Desk').trim().slice(0, 100),
            String(lead.status || 'New').trim().slice(0, 50),
            String(lead.priority || 'Warm').trim().slice(0, 20),
            safeFollowUp,
            lead.notes || ''
          ]
        );
        const r = result.rows[0];
        if (lead.notes && String(lead.notes).trim()) {
          await dbQuery(req, 
            'INSERT INTO lead_notes (lead_id, note_text, author) VALUES ($1, $2, $3)',
            [r.id, String(lead.notes).trim(), String(lead.counselor || 'Imported').trim().slice(0, 100)]
          ).catch(() => null);
        }
        added.push({
          id: r.id,
          name: r.full_name,
          phone: r.phone,
          email: r.email || '',
          city: r.city || '',
          qualification: r.qualification || '',
          college: r.college_university || '',
          course: r.interested_course || '',
          source: r.lead_source || 'Website',
          status: isLostLeadStatus(r.lead_status) ? 'Lost' : (r.lead_status || 'New'),
          priority: isConvertedLeadStatus(r.lead_status) ? 'Admitted' : (r.priority || 'Warm'),
          counselor: r.assigned_counsellor || 'Admissions Desk',
          nextFollowUpDate: r.next_follow_up_date || '',
          notes: r.notes || '',
          notesList: lead.notes ? [{ id: Date.now(), text: String(lead.notes).trim(), date: new Date().toISOString().replace('T', ' ').substring(0, 16), author: lead.counselor || 'Imported' }] : [],
          callHistory: [],
          createdAt: r.created_date || new Date().toISOString().split('T')[0]
        });
      } catch (rowErr) {
        console.warn('Bulk lead row insert error:', rowErr.message);
        errors.push({ name: lead.name, error: rowErr.message });
      }
    }
    res.status(201).json({ success: true, count: added.length, leads: added, errors });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/leads/:id/notes', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    const { text, author } = req.body;
    const result = await dbQuery(req, 
      'INSERT INTO lead_notes (lead_id, note_text, author) VALUES ($1, $2, $3) RETURNING *',
      [leadId, text, author || 'Counselor']
    );
    res.status(201).json({ success: true, note: result.rows[0] });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/leads/:id/calls', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    const { outcome, duration, notes, counselor, nextFollowUpDate } = req.body;
    const result = await dbQuery(req, 
      'INSERT INTO lead_call_history (lead_id, call_outcome, duration, remarks, counselor) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [leadId, outcome || 'Connected', duration || '2m 00s', notes || '', counselor || 'Counselor']
    );
    const parsedNext = nextFollowUpDate ? parseSafeFollowUpDate(nextFollowUpDate) : null;
    const nextYmd = parsedNext ? toISTDateStr(parsedNext) : null;
    const nextIsDue = Boolean(nextYmd && nextYmd <= getTodayISTDateStr());
    const updatedLeadRes = await dbQuery(
      req,
      `UPDATE leads
       SET next_follow_up_date = COALESCE($1, next_follow_up_date),
           lead_status = CASE
             WHEN LOWER(TRIM(COALESCE(lead_status, ''))) IN ('lead confirmed (admitted)', 'admitted', 'converted', 'converted / lost', 'lost', 'closed', 'not interested', 'junk', 'dead') THEN lead_status
             WHEN $3::boolean THEN 'Follow-up Required'
             WHEN lead_status IS NULL OR LOWER(TRIM(lead_status)) IN ('', 'new', 'new inquiry') THEN 'Contacted'
             ELSE lead_status
           END
       WHERE id = $2
       RETURNING *`,
      [parsedNext, leadId, nextIsDue]
    );
    const leadRow = updatedLeadRes.rows[0];
    if (parsedNext && leadRow && !isTerminalLeadStatus(leadRow.lead_status)) {
      await checkLeadFollowUpNotification(leadRow).catch(() => null);
    }
    res.status(201).json({ success: true, call: result.rows[0], leadStatus: leadRow?.lead_status });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.get('/api/leads/:id/timeline', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    if (!Number.isFinite(leadId)) {
      return res.status(400).json({ success: false, error: 'Invalid lead ID' });
    }
    await ensureTimelineTables().catch(() => false);
    const [notesRes, callsRes, timelineMsgsRes, timelineProfilesRes] = await Promise.all([
      dbQuery(req, 'SELECT * FROM lead_notes WHERE lead_id = $1 ORDER BY created_at DESC, id DESC', [leadId]).catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_call_history WHERE lead_id = $1 ORDER BY call_time DESC, id DESC', [leadId]).catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_timeline_messages WHERE lead_id = $1 ORDER BY created_at DESC, id DESC', [leadId]).catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_timeline_profiles WHERE lead_id = $1 LIMIT 1', [leadId]).catch(() => ({ rows: [] })),
    ]);
    const map = parseLeadActivityByLeadId(
      notesRes.rows,
      callsRes.rows,
      timelineMsgsRes.rows,
      timelineProfilesRes.rows
    );
    const activity = map.get(leadId) || { notesList: [], communications: [], callHistory: [], meta: null };
    return res.json({
      success: true,
      notesList: activity.notesList,
      communications: activity.communications,
      callHistory: activity.callHistory,
      meta: activity.meta,
      profile: activity.meta,
      emailConfigured: isEmailDeliveryConfigured(),
    });
  } catch (err) {
    console.error('API route error:', err.message);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/leads/:id/timeline', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    if (!Number.isFinite(leadId)) {
      return res.status(400).json({ success: false, error: 'Invalid lead ID' });
    }
    await ensureTimelineTables().catch(() => false);

    const {
      name,
      urgency,
      category,
      channel,
      direction,
      subject,
      message,
      author,
      senderKey,
      templateId,
      fromName,
      fromEmail,
      toName,
      toEmail,
      mailFromName,
      mailFromEmail,
      mailToName,
      mailToEmail,
      nextFollowUpDate,
      updateLeadFields,
      updateMeta,
      updateMailPrefs,
      sendRealEmail,
    } = req.body || {};

    const cleanName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : null;
    const cleanUrgency = typeof urgency === 'string' && urgency.trim() ? urgency.trim().slice(0, 40) : null;
    const cleanCategory = typeof category === 'string' && category.trim() ? category.trim().slice(0, 80) : null;
    const cleanChannel = typeof channel === 'string' && channel.trim() ? channel.trim().slice(0, 50) : null;
    const cleanAuthor = String(fromName || mailFromName || author || req.user?.name || 'Admissions Desk').trim().slice(0, 100);
    const cleanMsg = typeof message === 'string' ? message.trim() : '';
    const cleanSubj = typeof subject === 'string' ? subject.trim().slice(0, 255) : '';
    const cleanSenderKey = typeof senderKey === 'string' && senderKey.trim() ? senderKey.trim().slice(0, 80) : null;
    const cleanTemplateId = typeof templateId === 'string' && templateId.trim() ? templateId.trim().slice(0, 40) : null;
    const cleanFromName = String(mailFromName || fromName || cleanAuthor).trim().slice(0, 120);
    const cleanFromEmail = String(mailFromEmail || fromEmail || '').trim().slice(0, 150);
    const cleanToName = String(mailToName || toName || cleanName || '').trim().slice(0, 120);
    const cleanToEmail = String(mailToEmail || toEmail || '').trim().slice(0, 150);

    let emailDelivery = { sent: false, configured: isEmailDeliveryConfigured(), provider: 'none' };
    if (sendRealEmail === true && cleanChannel === 'Email' && (cleanMsg || cleanSubj)) {
      emailDelivery = await sendRealLeadEmail({
        toEmail: cleanToEmail,
        toName: cleanToName,
        fromName: cleanFromName,
        fromEmail: cleanFromEmail,
        subject: cleanSubj || `${cleanCategory || 'Course Inquiry'} — EduPulse Academy`,
        body: cleanMsg || cleanSubj,
      });

      if (emailDelivery.configured && !emailDelivery.sent) {
        return res.status(502).json({
          success: false,
          emailSent: false,
          configured: true,
          provider: emailDelivery.provider,
          error: emailDelivery.error || 'Failed to deliver email to student',
        });
      }
    }

    const isSendingComm = Boolean(cleanMsg || cleanSubj) && direction !== 'received';
    const tlFollowUpYmd = nextFollowUpDate ? toISTDateStr(nextFollowUpDate) : null;
    const tlFollowUpDue = Boolean(tlFollowUpYmd && tlFollowUpYmd <= getTodayISTDateStr());
    let updatedLeadRow = null;
    if (nextFollowUpDate || isSendingComm || (updateLeadFields !== false && (cleanName || cleanUrgency))) {
      const mappedPriority = cleanUrgency ? mapPriorityFromUrgency(cleanUrgency) : null;
      const upd = await dbQuery(
        req,
        `UPDATE leads
        SET full_name = COALESCE($1, full_name),
            priority = CASE
              WHEN LOWER(TRIM(COALESCE(lead_status, ''))) IN ('lead confirmed (admitted)', 'admitted', 'converted') THEN 'Admitted'
              ELSE COALESCE($2, priority)
            END,
            priority_updated_at = CASE
              WHEN LOWER(TRIM(COALESCE(lead_status, ''))) IN ('lead confirmed (admitted)', 'admitted', 'converted') THEN priority_updated_at
              WHEN $2 IS NOT NULL AND LOWER(TRIM($2)) <> LOWER(TRIM(COALESCE(priority, ''))) THEN NOW()
              ELSE priority_updated_at
            END,
            next_follow_up_date = CASE
              WHEN LOWER(TRIM(COALESCE(lead_status, ''))) IN ('lead confirmed (admitted)', 'admitted', 'converted') THEN NULL
              ELSE COALESCE($3, next_follow_up_date)
            END,
            lead_status = CASE
              WHEN LOWER(TRIM(COALESCE(lead_status, ''))) IN ('lead confirmed (admitted)', 'admitted', 'converted', 'converted / lost', 'lost', 'closed', 'not interested', 'junk', 'dead') THEN lead_status
              WHEN $6::boolean THEN 'Follow-up Required'
              WHEN $5::boolean AND (lead_status IS NULL OR LOWER(TRIM(lead_status)) IN ('', 'new', 'new inquiry')) THEN 'Contacted'
              ELSE lead_status
            END
        WHERE id = $4
        RETURNING *`,
        [
          updateLeadFields !== false ? cleanName : null,
          updateLeadFields !== false ? mappedPriority : null,
          nextFollowUpDate || null,
          leadId,
          isSendingComm,
          tlFollowUpDue
        ]
      );
      if (upd?.rows?.[0]) updatedLeadRow = upd.rows[0];
      if (updatedLeadRow && updatedLeadRow.next_follow_up_date && !isTerminalLeadStatus(updatedLeadRow.lead_status)) {
        await checkLeadFollowUpNotification(updatedLeadRow).catch(() => null);
      }
    }

    const shouldUpdateFormProfile = updateMeta !== false;
    const shouldUpdateMailProfile = updateMailPrefs === true || cleanChannel === 'Email';
    let savedProfileRow = null;

    if (shouldUpdateFormProfile || shouldUpdateMailProfile || (updateLeadFields !== false && cleanName)) {
      const profileLeadName = updateLeadFields !== false ? cleanName : null;
      const profileRes = await dbQuery(
        req,
        `INSERT INTO lead_timeline_profiles (
           lead_id, lead_name, urgency, category, communication_channel,
           last_subject, last_message,
           mail_sender_key, mail_from_name, mail_from_email, mail_to_name, mail_to_email, mail_template_id,
           updated_by, updated_at
         )
         VALUES (
           $1, $2, COALESCE($3, 'Medium'), COALESCE($4, 'Course Inquiry'), COALESCE($5, 'WhatsApp'),
           $6, $7,
           $8, $9, $10, $11, $12, COALESCE($13, 'demo'),
           $14, CURRENT_TIMESTAMP
         )
         ON CONFLICT (lead_id) DO UPDATE SET
           lead_name = COALESCE(EXCLUDED.lead_name, lead_timeline_profiles.lead_name),
           urgency = CASE WHEN $15::boolean THEN COALESCE($3, lead_timeline_profiles.urgency) ELSE lead_timeline_profiles.urgency END,
           category = CASE WHEN $15::boolean THEN COALESCE($4, lead_timeline_profiles.category) ELSE lead_timeline_profiles.category END,
           communication_channel = CASE WHEN $15::boolean THEN COALESCE($5, lead_timeline_profiles.communication_channel) ELSE lead_timeline_profiles.communication_channel END,
           last_subject = CASE WHEN $15::boolean THEN COALESCE($6, lead_timeline_profiles.last_subject) ELSE lead_timeline_profiles.last_subject END,
           last_message = CASE WHEN $15::boolean THEN COALESCE($7, lead_timeline_profiles.last_message) ELSE lead_timeline_profiles.last_message END,
           mail_sender_key = CASE WHEN $16::boolean THEN COALESCE($8, lead_timeline_profiles.mail_sender_key) ELSE lead_timeline_profiles.mail_sender_key END,
           mail_from_name = CASE WHEN $16::boolean THEN COALESCE($9, lead_timeline_profiles.mail_from_name) ELSE lead_timeline_profiles.mail_from_name END,
           mail_from_email = CASE WHEN $16::boolean THEN COALESCE($10, lead_timeline_profiles.mail_from_email) ELSE lead_timeline_profiles.mail_from_email END,
           mail_to_name = CASE WHEN $16::boolean THEN COALESCE($11, lead_timeline_profiles.mail_to_name) ELSE lead_timeline_profiles.mail_to_name END,
           mail_to_email = CASE WHEN $16::boolean THEN COALESCE($12, lead_timeline_profiles.mail_to_email) ELSE lead_timeline_profiles.mail_to_email END,
           mail_template_id = CASE WHEN $16::boolean THEN COALESCE($13, lead_timeline_profiles.mail_template_id) ELSE lead_timeline_profiles.mail_template_id END,
           updated_by = COALESCE(EXCLUDED.updated_by, lead_timeline_profiles.updated_by),
           updated_at = CURRENT_TIMESTAMP
         RETURNING *`,
        [
          leadId,
          profileLeadName,
          shouldUpdateFormProfile ? cleanUrgency : null,
          shouldUpdateFormProfile ? cleanCategory : null,
          shouldUpdateFormProfile ? cleanChannel : null,
          shouldUpdateFormProfile ? (cleanSubj || null) : null,
          shouldUpdateFormProfile ? (cleanMsg || null) : null,
          shouldUpdateMailProfile ? cleanSenderKey : null,
          shouldUpdateMailProfile ? (cleanFromName || null) : null,
          shouldUpdateMailProfile ? (cleanFromEmail || null) : null,
          shouldUpdateMailProfile ? (cleanToName || null) : null,
          shouldUpdateMailProfile ? (cleanToEmail || null) : null,
          shouldUpdateMailProfile ? cleanTemplateId : null,
          cleanAuthor,
          shouldUpdateFormProfile,
          shouldUpdateMailProfile,
        ]
      );
      if (profileRes?.rows?.[0]) savedProfileRow = profileRes.rows[0];
    }

    let createdComm = null;
    if (cleanMsg || cleanSubj) {
      const msgDirection = direction === 'received' ? 'received' : 'sent';
      const msgChannel = cleanChannel || 'WhatsApp';
      const msgSubject = cleanSubj || `${cleanCategory || 'Follow-up'} via ${msgChannel}`;
      const msgBody = cleanMsg || cleanSubj;
      const msgCategory = cleanCategory || 'Course Inquiry';
      const msgUrgency = cleanUrgency || 'Medium';

      const ins = await dbQuery(
        req,
        `INSERT INTO lead_timeline_messages (
           lead_id, direction, channel, subject, message, category, urgency,
           sender_name, sender_email, recipient_name, recipient_email, template_id,
           email_delivered, delivery_provider, delivery_message_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING *`,
        [
          leadId,
          msgDirection,
          msgChannel,
          msgSubject,
          msgBody,
          msgCategory,
          msgUrgency,
          cleanFromName || cleanAuthor,
          cleanFromEmail,
          cleanToName,
          cleanToEmail,
          cleanTemplateId,
          Boolean(emailDelivery.sent),
          emailDelivery.provider || 'none',
          emailDelivery.messageId || null,
        ]
      );
      if (ins?.rows?.[0]) {
        createdComm = formatTimelineMessageRow(ins.rows[0]);
      }
    }

    const formattedProfile = formatTimelineProfileRow(savedProfileRow);
    return res.status(201).json({
      success: true,
      emailSent: Boolean(emailDelivery.sent),
      emailConfigured: Boolean(emailDelivery.configured),
      provider: emailDelivery.provider,
      messageId: emailDelivery.messageId || null,
      emailReason: emailDelivery.sent ? undefined : emailDelivery.error,
      communication: createdComm,
      profile: formattedProfile,
      meta: formattedProfile,
      lead: updatedLeadRow
        ? {
            id: updatedLeadRow.id,
            name: updatedLeadRow.full_name,
            status: updatedLeadRow.lead_status,
            priority: updatedLeadRow.priority,
            urgency: cleanUrgency || mapUrgencyFromPriority(updatedLeadRow.priority),
            category: cleanCategory || 'Course Inquiry',
            communicationChannel: cleanChannel || 'WhatsApp',
            nextFollowUpDate: updatedLeadRow.next_follow_up_date || nextFollowUpDate || '',
          }
        : null,
    });
  } catch (err) {
    console.error('Timeline POST error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to save timeline communication' });
  }
});

// ==========================================
// Courses Endpoints (PostgreSQL)
// ==========================================
app.get('/api/courses', async (req, res) => {
  try {
    const [coursesRes, studentsRes, admissionsRes] = await Promise.all([
      dbQuery(req, 'SELECT * FROM courses ORDER BY id ASC'),
      dbQuery(req, `
        SELECT s.id, s.student_id_code, s.admission_no, s.phone,
               COALESCE(NULLIF(s.course, ''), c.name, a.course) as course
        FROM students s
        LEFT JOIN enrollments e ON s.id = e.student_id
        LEFT JOIN courses c ON e.course_id = c.id
        LEFT JOIN admissions a ON (s.admission_no = a.admission_no OR s.phone = a.phone)
      `),
      dbQuery(req, 'SELECT id, admission_no, phone, student_name, course, status FROM admissions')
    ]);

    const courses = coursesRes.rows.map(r => {
      const matchStu = studentsRes.rows.filter(s => isMatchCourse(s.course, r));
      const matchAdm = admissionsRes.rows.filter(a => isMatchCourse(a.course, r) && a.status !== 'Cancelled' && a.status !== 'Rejected');
      const uniqueKeys = new Set();
      matchStu.forEach(s => uniqueKeys.add(s.admission_no || s.phone || s.student_id_code || String(s.id)));
      matchAdm.forEach(a => uniqueKeys.add(a.admission_no || a.phone || a.student_name || String(a.id)));

      return {
        id: r.id,
        name: r.name,
        code: r.code,
        category: r.category,
        durationWeeks: Number(r.duration_weeks),
        fee: Number(r.fee_amount),
        description: r.description || '',
        activeStudents: uniqueKeys.size
      };
    });
    res.json({ success: true, data: courses });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

async function assignCourseToTrainer(req, { trainerId, trainerName, courseName }) {
  const cName = String(courseName || '').trim();
  if (!cName) return;
  const parsedId = trainerId !== undefined && trainerId !== null && String(trainerId).trim() !== ''
    ? parseInt(String(trainerId), 10)
    : NaN;
  const cleanName = String(trainerName || '').trim();
  if (Number.isNaN(parsedId) && (!cleanName || cleanName.toLowerCase() === 'unassigned')) return;

  const tRes = !Number.isNaN(parsedId)
    ? await dbQuery(req, `SELECT id, assigned_courses FROM trainers WHERE id = $1 LIMIT 1`, [parsedId])
    : await dbQuery(req, `SELECT id, assigned_courses FROM trainers WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`, [cleanName]);

  const trainerRow = tRes.rows[0];
  if (!trainerRow) return;

  let existing = [];
  if (Array.isArray(trainerRow.assigned_courses)) {
    existing = trainerRow.assigned_courses;
  } else if (typeof trainerRow.assigned_courses === 'string') {
    try { existing = JSON.parse(trainerRow.assigned_courses) || []; } catch { existing = []; }
  }

  const alreadyHas = existing.some(
    (c) => String(c || '').trim().toLowerCase() === cName.toLowerCase()
  );
  if (!alreadyHas) {
    const updated = [...existing, cName];
    await dbQuery(
      req,
      `UPDATE trainers SET assigned_courses = $1::jsonb WHERE id = $2`,
      [JSON.stringify(updated), trainerRow.id]
    );
  }
}

app.post('/api/courses', async (req, res) => {
  try {
    const { name, code, category, durationWeeks, fee, description, trainerId, trainerName } = req.body;
    if (!name) {
      return res.status(400).json({ success: false, message: 'Course name is required' });
    }
    const courseCode = code || `CRS-${Date.now().toString().slice(-4)}`;
    const result = await dbQuery(req, 
      `INSERT INTO courses (name, code, category, duration_weeks, fee_amount, description)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (code) DO UPDATE SET name = $1, category = $3, duration_weeks = $4, fee_amount = $5, description = $6
       RETURNING *`,
      [name, courseCode, category || 'General', Number(durationWeeks) || 12, Number(fee) || 0, description || '']
    );
    const r = result.rows[0];
    await assignCourseToTrainer(req, { trainerId, trainerName, courseName: r.name });
    res.status(201).json({
      success: true,
      course: {
        id: r.id,
        name: r.name,
        code: r.code,
        category: r.category,
        durationWeeks: Number(r.duration_weeks),
        fee: Number(r.fee_amount),
        description: r.description,
        trainerId: trainerId || '',
        trainerName: trainerName || 'Unassigned'
      }
    });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.put('/api/courses/:id', async (req, res) => {
  try {
    const courseId = parseInt(req.params.id, 10);
    const { name, category, durationWeeks, fee, description, trainerId, trainerName } = req.body;
    const result = await dbQuery(req, 
      `UPDATE courses SET
        name = COALESCE($1, name),
        category = COALESCE($2, category),
        duration_weeks = COALESCE($3, duration_weeks),
        fee_amount = COALESCE($4, fee_amount),
        description = COALESCE($5, description)
       WHERE id = $6
       RETURNING *`,
      [name, category, durationWeeks ? Number(durationWeeks) : null, fee ? Number(fee) : null, description, courseId]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Course not found' });
    const updatedCourse = result.rows[0];
    await assignCourseToTrainer(req, { trainerId, trainerName, courseName: updatedCourse.name });
    res.json({ success: true, course: updatedCourse });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.delete('/api/courses/:id', async (req, res) => {
  try {
    const rawId = decodeURIComponent(req.params.id || '').trim();
    const isInt = /^\d+$/.test(rawId);
    const courseId = isInt ? parseInt(rawId, 10) : null;
    const qCode = req.query.code ? decodeURIComponent(String(req.query.code)).trim() : '';

    if (!rawId && !qCode) {
      return res.status(400).json({ success: false, error: 'Course identifier required' });
    }

    const findRes = await dbQuery(
      req,
      isInt
        ? 'SELECT id FROM courses WHERE id = $1 OR ($2 <> \'\' AND code = $2)'
        : 'SELECT id FROM courses WHERE code = $1 OR ($2 <> \'\' AND code = $2)',
      isInt ? [courseId, qCode] : [rawId, qCode]
    );

    const idsToDelete = findRes.rows.map((r) => r.id);
    if (idsToDelete.length === 0) {
      return res.status(404).json({ success: false, error: 'Course not found' });
    }

    for (const cid of idsToDelete) {
      await dbQuery(req, 'UPDATE enrollments SET course_id = NULL WHERE course_id = $1', [cid]).catch(() => null);
      await dbQuery(req, 'UPDATE batches SET course_id = NULL WHERE course_id = $1', [cid]).catch(() => null);
      await dbQuery(req, 'DELETE FROM courses WHERE id = $1', [cid]);
      await recordAudit(pool, {
        actor: req.user,
        action: 'course_deleted',
        entityType: 'courses',
        entityId: cid,
        req,
      });
    }

    return res.json({ success: true, message: 'Course deleted successfully' });
  } catch (err) {
    console.error('Course delete error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete course' });
  }
});

// ==========================================
// Batches Endpoints (PostgreSQL)
// ==========================================
app.get('/api/batches', async (req, res) => {
  try {
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole ? await resolveEffectiveTrainerId(req.user) : null;
    const result = await dbQuery(req, `
      SELECT b.*, t.name as trainer_name, c.name as course_name
      FROM batches b
      LEFT JOIN trainers t ON b.trainer_id = t.id
      LEFT JOIN courses c ON b.course_id = c.id
      ORDER BY b.id ASC
    `);

    let batches = result.rows.map(r => ({
      id: r.id,
      batchCode: r.batch_code || `BATCH-${String(r.id).padStart(3, '0')}`,
      name: r.batch_name,
      course: r.course_name || 'Not Assigned',
      trainerId: r.trainer_id,
      instructor: r.trainer_name || r.instructor_name || 'Faculty',
      startDate: toISTDateStr(r.start_date) || r.start_date,
      endDate: toISTDateStr(r.end_date) || r.end_date,
      timing: r.schedule_time,
      workingDays: r.working_days || 'Mon-Fri',
      mode: r.mode || 'Classroom',
      capacity: r.max_capacity || 25,
      enrolled: r.active_enrolled_count ?? r.current_enrolled ?? 0,
      status: r.status || 'Upcoming',
      room: r.room || 'Lab 1',
      rescheduledSessions: Array.isArray(r.rescheduled_sessions) ? r.rescheduled_sessions : []
    }));

    if (isTrainerRole) {
      if (effectiveTrainerId) {
        const tRes = await dbQuery(req, 'SELECT assigned_batches, assigned_courses FROM trainers WHERE id = $1 LIMIT 1', [effectiveTrainerId]);
        const assignedSet = new Set(
          (Array.isArray(tRes.rows[0]?.assigned_batches) ? tRes.rows[0].assigned_batches : [])
            .map(n => String(n || '').trim().toLowerCase())
            .filter(Boolean)
        );
        const assignedCourses = Array.isArray(tRes.rows[0]?.assigned_courses)
          ? tRes.rows[0].assigned_courses.filter(Boolean)
          : [];
        batches = batches.filter((b) => {
          const isTrainerBatch =
            Number(b.trainerId) === Number(effectiveTrainerId) ||
            (b.name && assignedSet.has(String(b.name).trim().toLowerCase()));
          if (!isTrainerBatch) return false;
          if (assignedCourses.length > 0 && b.course) {
            return assignedCourses.some((ac) => isMatchCourse(ac, { name: b.course }));
          }
          return true;
        });
      } else {
        batches = [];
      }
    }
    res.json({ success: true, data: batches });
  } catch (err) {
    console.error('API route error:', err.message);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/batches', async (req, res) => {
  try {
    const {
      name, batchCode, courseId, trainerId, instructor,
      startDate, endDate, timing, workingDays, capacity, mode, status, room
    } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Batch name is required' });

    let finalCourseId = courseId || null;
    if (!finalCourseId && req.body.course) {
      const cRes = await dbQuery(req, 'SELECT id FROM courses WHERE name = $1 LIMIT 1', [req.body.course]);
      finalCourseId = cRes.rows[0]?.id || null;
    }

    const code = batchCode || `BATCH-${Date.now().toString().slice(-4)}`;
    const result = await dbQuery(
      req,
      `INSERT INTO batches (
        batch_code, batch_name, course_id, trainer_id, instructor_name,
        start_date, end_date, schedule_time, working_days, mode, max_capacity, status, room
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        code, name, finalCourseId, trainerId || null, instructor || 'Faculty',
        startDate || new Date().toISOString().split('T')[0], endDate || null,
        timing || 'Morning', workingDays || 'Mon-Fri', mode || 'Classroom',
        Number(capacity) || 25, status || 'Upcoming', room || 'Classroom'
      ]
    );
    const r = result.rows[0];

    if (trainerId) {
      await dbQuery(
        req,
        `UPDATE trainers
         SET assigned_batches = COALESCE(assigned_batches, '[]'::jsonb) || to_jsonb($1::text)
         WHERE id = $2
           AND NOT EXISTS (
             SELECT 1 FROM jsonb_array_elements_text(COALESCE(assigned_batches, '[]'::jsonb)) elem
             WHERE LOWER(TRIM(elem)) = LOWER(TRIM($1::text))
           )`,
        [name, trainerId]
      ).catch(err => console.warn('Trainer batch sync error:', err.message));

      try {
        const trRes = await dbQuery(req, 'SELECT id, name, email FROM trainers WHERE id = $1 LIMIT 1', [trainerId]);
        const tr = trRes.rows[0];
        if (tr) {
          await createNotification({
            type: 'batch',
            title: `New Batch Assigned: ${r.batch_name}`,
            description: `${req.body.course || 'Course'} • ${r.schedule_time} (${r.working_days || 'Mon-Fri'}) • ${r.mode || 'Classroom'} - ${r.room || 'Lab 1'}`,
            category: 'Batch Assignment',
            relatedId: r.id,
            entityType: 'batch',
            eventKey: `trainer_batch_assigned:${r.id}:${tr.id}`,
            metadata: {
              targetRole: 'trainer',
              trainerId: String(tr.id),
              batchId: r.id,
              batchCode: r.batch_code,
              batchName: r.batch_name,
            },
          }).catch((err) => console.warn('Batch trainer notification warning:', err.message));

          if (isDeliverableEmail(tr.email)) {
            await sendTrainerBatchAssignedEmail({
              toEmail: tr.email,
              trainerName: tr.name,
              batchName: r.batch_name,
              batchCode: r.batch_code,
              courseName: req.body.course || '',
              startDate: toISTDateStr(r.start_date) || '',
              timing: r.schedule_time,
              workingDays: r.working_days || 'Mon-Fri',
              mode: r.mode || 'Classroom',
              room: r.room || 'Lab 1',
              batchId: r.id,
            }).catch((err) => console.warn('Trainer batch assign email warning:', err.message));
          }
        }
      } catch (notifyErr) {
        console.warn('Trainer batch notify warning:', notifyErr.message);
      }
    }

    res.status(201).json({
      success: true,
      batch: {
        id: r.id,
        batchCode: r.batch_code,
        name: r.batch_name,
        course: req.body.course || 'Not Assigned',
        trainerId: r.trainer_id,
        instructor: r.instructor_name,
        startDate: r.start_date,
        endDate: r.end_date,
        timing: r.schedule_time,
        workingDays: r.working_days,
        mode: r.mode,
        capacity: r.max_capacity,
        enrolled: r.active_enrolled_count ?? r.current_enrolled ?? 0,
        status: r.status,
        room: r.room
      }
    });
  } catch (err) {
    console.error('API route error:', err.message);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.put('/api/batches/:id', async (req, res) => {
  try {
    const batchId = parseInt(req.params.id, 10);
    const {
      name, courseId, trainerId, instructor, startDate, endDate,
      timing, workingDays, mode, capacity, status, room
    } = req.body;

    let finalCourseId = courseId || null;
    if (!finalCourseId && req.body.course) {
      const cRes = await dbQuery(req, 'SELECT id FROM courses WHERE name = $1 LIMIT 1', [req.body.course]);
      finalCourseId = cRes.rows[0]?.id || null;
    }

    const prevBatchRes = await dbQuery(req, 'SELECT trainer_id FROM batches WHERE id = $1 LIMIT 1', [batchId]);
    const prevTrainerId = prevBatchRes.rows[0]?.trainer_id || null;

    const result = await dbQuery(
      req,
      `UPDATE batches SET
        batch_name = COALESCE($1, batch_name),
        course_id = COALESCE($2, course_id),
        trainer_id = COALESCE($3, trainer_id),
        instructor_name = COALESCE($4, instructor_name),
        start_date = COALESCE($5::date, start_date),
        end_date = COALESCE($6::date, end_date),
        schedule_time = COALESCE($7, schedule_time),
        working_days = COALESCE($8, working_days),
        mode = COALESCE($9, mode),
        max_capacity = COALESCE($10, max_capacity),
        status = COALESCE($11, status),
        room = COALESCE($12, room)
       WHERE id = $13
       RETURNING *`,
      [
        name, finalCourseId, trainerId || null, instructor, startDate || null, endDate || null,
        timing, workingDays, mode, capacity ? Number(capacity) : null, status, room, batchId
      ]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Batch not found' });
    const updatedRow = result.rows[0];

    if (trainerId && Number(trainerId) !== Number(prevTrainerId)) {
      try {
        const trRes = await dbQuery(req, 'SELECT id, name, email FROM trainers WHERE id = $1 LIMIT 1', [trainerId]);
        const tr = trRes.rows[0];
        if (tr) {
          await createNotification({
            type: 'batch',
            title: `Batch Assigned: ${updatedRow.batch_name}`,
            description: `${req.body.course || 'Course'} • ${updatedRow.schedule_time} (${updatedRow.working_days || 'Mon-Fri'})`,
            category: 'Batch Assignment',
            relatedId: updatedRow.id,
            entityType: 'batch',
            eventKey: `trainer_batch_reassigned:${updatedRow.id}:${tr.id}:${Date.now()}`,
            metadata: {
              targetRole: 'trainer',
              trainerId: String(tr.id),
              batchId: updatedRow.id,
              batchCode: updatedRow.batch_code,
              batchName: updatedRow.batch_name,
            },
          }).catch((err) => console.warn('Batch trainer reassign notification warning:', err.message));

          if (isDeliverableEmail(tr.email)) {
            await sendTrainerBatchAssignedEmail({
              toEmail: tr.email,
              trainerName: tr.name,
              batchName: updatedRow.batch_name,
              batchCode: updatedRow.batch_code,
              courseName: req.body.course || '',
              startDate: toISTDateStr(updatedRow.start_date) || '',
              timing: updatedRow.schedule_time,
              workingDays: updatedRow.working_days || 'Mon-Fri',
              mode: updatedRow.mode || 'Classroom',
              room: updatedRow.room || 'Lab 1',
              batchId: updatedRow.id,
            }).catch((err) => console.warn('Trainer batch reassign email warning:', err.message));
          }

          await notifyBatchStudents({
            batchId: updatedRow.id,
            batchName: updatedRow.batch_name,
            type: 'trainer_assigned',
            title: `Trainer Updated: ${updatedRow.batch_name}`,
            description: `${tr.name} has been assigned as the trainer for your batch ${updatedRow.batch_name}${req.body.course ? ` (${req.body.course})` : ''}.`,
            category: 'Academics',
            related_id: updatedRow.id,
            entity_type: 'batch',
            eventKeyPrefix: `stu_trainer_assigned:${updatedRow.id}:${tr.id}:${Date.now()}`,
            metadata: { trainerName: tr.name, courseName: req.body.course || '' },
          });
        }
      } catch (notifyErr) {
        console.warn('Trainer batch reassign notify warning:', notifyErr.message);
      }
    }

    res.json({ success: true, batch: updatedRow });
  } catch (err) {
    console.error('API route error:', err.message);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.delete('/api/batches/:id', async (req, res) => {
  try {
    const batchId = parseInt(req.params.id, 10);
    await dbQuery(req, 'DELETE FROM batches WHERE id = $1', [batchId]);
    await recordAudit(pool, {
      actor: req.user,
      action: 'batch_deleted',
      entityType: 'batches',
      entityId: batchId,
      req,
    });
    res.json({ success: true, message: 'Batch deleted successfully' });
  } catch (err) {
    console.error('Batch delete error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to delete batch' });
  }
});

app.post('/api/batches/:id/assign', async (req, res) => {
  try {
    const batchId = parseInt(req.params.id, 10);
    const { studentIds } = req.body;
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ success: false, message: 'No students selected' });
    }

    const bRes = await dbQuery(
      req,
      `SELECT b.batch_name, b.course_id, c.name AS course_name, COALESCE(c.fee_amount, 0) AS course_fee,
              b.instructor_name, b.schedule_time, b.working_days
       FROM batches b
       LEFT JOIN courses c ON c.id = b.course_id
       WHERE b.id = $1`,
      [batchId]
    );
    if (bRes.rows.length === 0) return res.status(404).json({ success: false, message: 'Batch not found' });
    const batchInfo = bRes.rows[0];
    const batchName = batchInfo.batch_name;
    const batchCourseId = batchInfo.course_id || null;
    const batchCourseName = batchInfo.course_name || '';
    const batchCourseFee = Number(batchInfo.course_fee || 0);

    for (const stuId of studentIds) {
      const sameBatchCheck = await dbQuery(
        req,
        `SELECT id FROM enrollments
         WHERE student_id = $1 AND batch_id = $2 AND deleted_at IS NULL
           AND COALESCE(lifecycle_status, 'Active') <> 'Dropped'
         LIMIT 1`,
        [stuId, batchId]
      );
      if (sameBatchCheck.rows.length === 0) {
        const unbatchedCheck = await dbQuery(
          req,
          `SELECT id FROM enrollments
           WHERE student_id = $1 AND batch_id IS NULL AND deleted_at IS NULL
             AND ($2::int IS NULL OR course_id IS NULL OR course_id = $2)
           ORDER BY id ASC LIMIT 1`,
          [stuId, batchCourseId]
        );
        if (unbatchedCheck.rows.length > 0) {
          await dbQuery(
            req,
            'UPDATE enrollments SET batch_id = $1, course_id = COALESCE(course_id, $2) WHERE id = $3',
            [batchId, batchCourseId, unbatchedCheck.rows[0].id]
          );
        } else {
          await dbQuery(
            req,
            `INSERT INTO enrollments (student_id, course_id, batch_id, total_fee, discount, paid_fee, due_fee, status, lifecycle_status)
             VALUES ($1, $2, $3, $4, 0, 0, $4, 'Enrolled', 'Active')`,
            [stuId, batchCourseId, batchId, batchCourseFee]
          );
        }
      }

      await notifyStudent({
        studentId: Number(stuId),
        type: 'batch_assigned',
        title: `Course & Batch Assigned: ${batchCourseName || batchName}`,
        description: `You have been assigned to ${batchCourseName ? `${batchCourseName} (` : ''}${batchName}${batchCourseName ? ')' : ''}.${batchInfo.schedule_time ? ` Schedule: ${batchInfo.schedule_time}` : ''}`,
        category: 'Academics',
        related_id: Number(batchId),
        entity_type: 'batch',
        event_key: `stu_batch_assign:${batchId}:${stuId}:${Date.now()}`,
        metadata: { batchId: Number(batchId), batchName, courseName: batchCourseName },
      });
    }

    await dbQuery(
      req,
      `UPDATE batches
       SET current_enrolled = (
         SELECT COUNT(DISTINCT student_id)::int
         FROM enrollments
         WHERE batch_id = $1 AND deleted_at IS NULL AND COALESCE(lifecycle_status, 'Active') <> 'Dropped'
       )
       WHERE id = $1`,
      [batchId]
    ).catch(() => null);

    try {
      const stuEmailRes = await dbQuery(
        req,
        `SELECT DISTINCT ON (s.id)
                s.id, s.student_id_code, CONCAT_WS(' ', s.first_name, s.last_name) AS name,
                COALESCE(NULLIF(s.email, ''), u.email) AS email,
                COALESCE(NULLIF($2, ''), NULLIF(s.course, ''), a.course) AS course
         FROM students s
         LEFT JOIN crm_users u ON u.student_id = s.id AND u.role = 'student'
         LEFT JOIN admissions a ON (s.admission_no = a.admission_no OR (s.phone IS NOT NULL AND s.phone <> '' AND s.phone = a.phone))
         WHERE s.id = ANY($1::int[])
         ORDER BY s.id`,
        [studentIds.map(Number).filter(Number.isFinite), batchCourseName]
      );
      for (const st of stuEmailRes.rows) {
        if (!isDeliverableEmail(st.email)) continue;
        await sendStudentUpdateEmail({
          toEmail: st.email,
          studentName: st.name,
          studentIdCode: st.student_id_code,
          subject: `Course & Batch Assigned: ${st.course || batchName}`,
          heading: 'Course & Batch Assignment Confirmed',
          introText: `You have been enrolled/assigned to ${st.course ? `course "${st.course}" in ` : ''}batch "${batchName}".`,
          details: [
            ...(st.course ? [{ label: 'Course', value: st.course }] : []),
            { label: 'Batch', value: batchName },
            ...(batchInfo.instructor_name ? [{ label: 'Trainer', value: batchInfo.instructor_name }] : []),
            ...(batchInfo.schedule_time ? [{ label: 'Timing', value: batchInfo.schedule_time }] : []),
            ...(batchInfo.working_days ? [{ label: 'Days', value: batchInfo.working_days }] : []),
          ],
          emailType: 'student_batch_assigned',
          studentId: st.id,
        }).catch((err) => console.warn('Batch assign email warning:', err.message));
      }
    } catch (emailErr) {
      console.warn('Batch assign email lookup warning:', emailErr.message);
    }

    res.json({ success: true, message: 'Students assigned successfully' });
    checkAndNotifyTrainerBatchFull({ batchId, batchName }).catch(() => null);
  } catch (err) {
    console.error('Assign students error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to assign students' });
  }
});

app.post('/api/batches/transfer', async (req, res) => {
  try {
    const { studentId, newBatchId } = req.body;
    if (!studentId || !newBatchId) {
      return res.status(400).json({ success: false, message: 'Student and New Batch are required' });
    }

    const bRes = await dbQuery(
      req,
      `SELECT b.batch_name, b.course_id, c.name AS course_name
       FROM batches b
       LEFT JOIN courses c ON c.id = b.course_id
       WHERE b.id = $1`,
      [newBatchId]
    );
    if (bRes.rows.length === 0) return res.status(404).json({ success: false, message: 'New Batch not found' });
    const newBatchName = bRes.rows[0].batch_name;
    const newCourseId = bRes.rows[0].course_id || null;
    const newCourseName = bRes.rows[0].course_name || '';

    await dbQuery(
      req,
      'UPDATE enrollments SET batch_id = $1, course_id = COALESCE($2, course_id) WHERE student_id = $3 AND deleted_at IS NULL',
      [newBatchId, newCourseId, studentId]
    );

    // Sync Admissions + all denormalized batch columns (so Admissions Register updates too)
    try {
      await syncStudentBatchEverywhere(req, {
        studentId: Number(studentId),
        batchId: Number(newBatchId),
        batchName: newBatchName,
      });
    } catch (syncErr) {
      console.warn('Batch transfer admissions sync warning:', syncErr.message);
    }

    try {
      const stuRes = await dbQuery(
        req,
        `SELECT s.id, s.student_id_code, CONCAT_WS(' ', s.first_name, s.last_name) AS name,
                COALESCE(NULLIF(s.email, ''), u.email) AS email,
                COALESCE(NULLIF($2, ''), NULLIF(s.course, ''), a.course) AS course
         FROM students s
         LEFT JOIN crm_users u ON u.student_id = s.id AND u.role = 'student'
         LEFT JOIN admissions a ON (s.admission_no = a.admission_no OR (s.phone IS NOT NULL AND s.phone <> '' AND s.phone = a.phone))
         WHERE s.id = $1 LIMIT 1`,
        [studentId, newCourseName]
      );
      const st = stuRes.rows[0];
      if (st && isDeliverableEmail(st.email)) {
        await sendStudentUpdateEmail({
          toEmail: st.email,
          studentName: st.name,
          studentIdCode: st.student_id_code,
          subject: `Batch Transfer Confirmed: ${newBatchName}`,
          heading: 'Batch Transfer Notice',
          introText: `Your batch has been updated to "${newBatchName}".`,
          details: [
            { label: 'New Batch', value: newBatchName },
            ...(st.course ? [{ label: 'Course', value: st.course }] : []),
          ],
          emailType: 'student_batch_transfer',
          studentId: st.id,
        }).catch((err) => console.warn('Batch transfer email warning:', err.message));
      }
    } catch (emailErr) {
      console.warn('Batch transfer email lookup warning:', emailErr.message);
    }

    await notifyStudent({
      studentId: Number(studentId),
      type: 'batch_assigned',
      title: `Batch Transferred: ${newBatchName}`,
      description: `You have been transferred to batch "${newBatchName}". Check your timetable for updated class timings.`,
      category: 'Academics',
      related_id: Number(newBatchId),
      entity_type: 'batch',
      event_key: `stu_batch_transfer:${newBatchId}:${studentId}:${Date.now()}`,
      metadata: { batchId: Number(newBatchId), batchName: newBatchName },
    });

    res.json({ success: true, message: 'Student transferred successfully' });
    checkAndNotifyTrainerBatchFull({ batchId: newBatchId, batchName: newBatchName }).catch(() => null);
  } catch (err) {
    console.error('Transfer student error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to transfer student' });
  }
});

app.post('/api/batches/:id/reschedule', async (req, res) => {
  try {
    const batchId = parseInt(req.params.id, 10);
    const { originalDate, newTime, newRoom, isCancelled, rescheduleNote } = req.body || {};
    if (!originalDate) {
      return res.status(400).json({ success: false, message: 'originalDate is required' });
    }

    const existing = await dbQuery(req, 'SELECT batch_name, trainer_id, rescheduled_sessions FROM batches WHERE id = $1', [batchId]);
    if (existing.rows.length === 0) return res.status(404).json({ success: false, message: 'Batch not found' });

    const batchRow = existing.rows[0];
    const current = Array.isArray(batchRow.rescheduled_sessions) ? batchRow.rescheduled_sessions : [];
    const nextSessions = [
      ...current.filter(s => s.originalDate !== originalDate),
      { originalDate, newTime, newRoom, isCancelled: Boolean(isCancelled), ...(rescheduleNote ? { rescheduleNote } : {}) }
    ];

    await dbQuery(
      req,
      'UPDATE batches SET rescheduled_sessions = $1::jsonb WHERE id = $2',
      [JSON.stringify(nextSessions), batchId]
    );

    if (batchRow.trainer_id) {
      await createNotification({
        type: 'schedule',
        title: isCancelled
          ? `Class Cancelled: ${batchRow.batch_name}`
          : `Class Rescheduled: ${batchRow.batch_name}`,
        description: isCancelled
          ? `Session on ${originalDate} cancelled.${rescheduleNote ? ` Note: ${rescheduleNote}` : ''}`
          : `Session on ${originalDate} updated to ${newTime || 'new time'}${newRoom ? ` (${newRoom})` : ''}.${rescheduleNote ? ` Note: ${rescheduleNote}` : ''}`,
        category: 'Schedule Update',
        relatedId: batchId,
        entityType: 'batch',
        eventKey: `trainer_batch_rescheduled:${batchId}:${originalDate}:${Date.now()}`,
        metadata: {
          targetRole: 'trainer',
          trainerId: String(batchRow.trainer_id),
          batchId,
          originalDate,
          isCancelled: Boolean(isCancelled),
        },
      }).catch((err) => console.warn('Trainer reschedule notification warning:', err.message));
    }

    try {
      const enrolledRes = await dbQuery(
        req,
        `SELECT DISTINCT s.id, s.student_id_code, CONCAT_WS(' ', s.first_name, s.last_name) AS name,
                COALESCE(NULLIF(s.email, ''), a.email) AS email,
                b.batch_name
         FROM enrollments e
         JOIN students s ON e.student_id = s.id
         JOIN batches b ON e.batch_id = b.id
         LEFT JOIN admissions a ON (s.admission_no = a.admission_no OR s.phone = a.phone)
         WHERE e.batch_id = $1 AND e.deleted_at IS NULL AND s.deleted_at IS NULL`,
        [batchId]
      );
      for (const st of enrolledRes.rows) {
        if (!isDeliverableEmail(st.email)) continue;
        const subject = isCancelled
          ? `Class Cancelled (${originalDate}) — ${st.batch_name}`
          : `Class Rescheduled (${originalDate}) — ${st.batch_name}`;
        const introText = isCancelled
          ? `Your class session scheduled for ${originalDate} in batch "${st.batch_name}" has been cancelled.`
          : `Your class session scheduled for ${originalDate} in batch "${st.batch_name}" has been updated.`;
        await sendStudentUpdateEmail({
          toEmail: st.email,
          studentName: st.name,
          studentIdCode: st.student_id_code,
          subject,
          heading: isCancelled ? 'Class Cancellation Notice' : 'Class Schedule Update',
          introText,
          details: [
            { label: 'Batch', value: st.batch_name },
            { label: 'Original Date', value: originalDate },
            ...(!isCancelled && newTime ? [{ label: 'Updated Time', value: newTime }] : []),
            ...(!isCancelled && newRoom ? [{ label: 'Room / Link', value: newRoom }] : []),
          ],
          emailType: 'student_batch_schedule',
          studentId: st.id,
        }).catch((err) => console.warn('Batch reschedule email warning:', err.message));
      }
    } catch (emailErr) {
      console.warn('Batch reschedule email lookup warning:', emailErr.message);
    }

    res.json({ success: true, rescheduledSessions: nextSessions });

    notifyBatchStudents({
      batchId,
      batchName: batchRow.batch_name,
      type: 'schedule',
      title: isCancelled
        ? `Class Cancelled: ${batchRow.batch_name}`
        : `Timetable Updated: ${batchRow.batch_name}`,
      description: isCancelled
        ? `Your class scheduled on ${originalDate} has been cancelled.${rescheduleNote ? ` Note: ${rescheduleNote}` : ''}`
        : `Your class on ${originalDate} has been rescheduled${newTime ? ` to ${newTime}` : ''}${newRoom ? ` (${newRoom})` : ''}.${rescheduleNote ? ` Note: ${rescheduleNote}` : ''}`,
      category: 'Timetable',
      related_id: batchId,
      entity_type: 'schedule',
      eventKeyPrefix: `stu_reschedule:${batchId}:${originalDate}:${Date.now()}`,
      metadata: { originalDate, newTime, newRoom, isCancelled: Boolean(isCancelled) },
    }).catch(() => null);
  } catch (err) {
    console.error('Reschedule batch error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to reschedule class' });
  }
});

// ==========================================
// Admissions Endpoints (PostgreSQL)
// ==========================================
app.get('/api/admissions', async (req, res) => {
  try {
    const result = await dbQuery(req, 'SELECT * FROM admissions WHERE COALESCE(student_deleted, FALSE) = FALSE ORDER BY id DESC');
    const formatted = result.rows.map(r => ({
      id: r.id,
      admissionNo: r.admission_no,
      applicationNo: r.application_no,
      studentName: r.student_name,
      phone: r.phone,
      email: r.email,
      guardianName: r.guardian_name,
      guardianPhone: r.guardian_phone,
      address: r.address,
      course: r.course,
      batch: r.batch,
      duration: r.duration,
      admissionDate: r.admission_date,
      totalCourseFee: Number(r.total_course_fee) || 0,
      discount: Number(r.discount) || 0,
      discountReason: r.discount_reason,
      netFee: Number(r.net_fee) || 0,
      admissionFeePaid: Number(r.admission_fee_paid) || 0,
      feeDue: Number(r.fee_due) || 0,
      paymentPlan: r.payment_plan,
      status: r.status,
      counselor: r.counselor,
      notes: r.notes,
      student_name: r.student_name,
      admission_no: r.admission_no,
      application_no: r.application_no
    }));
    res.json({ success: true, data: formatted });
  } catch (err) {
    res.json({ success: true, data: [] });
  }
});

app.post('/api/admissions', async (req, res) => {
  try {
    const studentName = req.body.studentName || req.body.student_name || req.body.name;
    const phone = req.body.phone || req.body.contact || '';
    const course = req.body.course || req.body.courseName || 'Full Stack Web Development (MERN)';
    const email = String(req.body.email || '').trim().toLowerCase();
    const guardianName = req.body.guardianName || req.body.guardian || '';
    const guardianPhone = req.body.guardianPhone || '';
    const address = req.body.address || '';
    const batch = req.body.batch || 'General Cohort';
    const duration = req.body.duration || '16 Weeks';
    const admissionDate = req.body.admissionDate || new Date().toISOString().split('T')[0];
    const totalCourseFee = req.body.totalCourseFee || 45000;
    const discount = req.body.discount || 0;
    const discountReason = req.body.discountReason || '';
    const admissionFeePaid = req.body.admissionFeePaid || 0;
    const paymentPlan = req.body.paymentPlan || 'One-Time Full Payment';
    const counselor = req.body.counselor || 'Admissions Desk';
    const notes = req.body.notes || '';
    const status = req.body.status || 'Admission Confirmed';

    if (!studentName || !phone || !email) {
      return res.status(400).json({ success: false, message: 'Student Name, Phone, and Email are required' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
    }

    const cleanLast10 = String(phone).replace(/\D/g, '').slice(-10);
    const existingAdmRes = await dbQuery(req, 
      `SELECT * FROM admissions
       WHERE ($1::text IS NOT NULL AND admission_no = $1)
          OR (
            LOWER(TRIM(student_name)) = LOWER(TRIM($2))
            AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3
            AND LOWER(TRIM(course)) = LOWER(TRIM($4))
            AND created_at > NOW() - INTERVAL '2 minutes'
          )
       ORDER BY id DESC LIMIT 1`,
      [req.body.admissionNo || null, studentName, cleanLast10, course]
    );

    if (existingAdmRes.rows.length > 0) {
      const existingRow = existingAdmRes.rows[0];
      return res.json({
        success: true,
        duplicatePrevented: true,
        admission: {
          id: existingRow.id,
          admissionNo: existingRow.admission_no,
          applicationNo: existingRow.application_no,
          studentName: existingRow.student_name,
          phone: existingRow.phone,
          email: existingRow.email,
          course: existingRow.course,
          batch: existingRow.batch,
          duration: existingRow.duration,
          admissionDate: existingRow.admission_date,
          totalCourseFee: Number(existingRow.total_course_fee) || 0,
          discount: Number(existingRow.discount) || 0,
          netFee: Number(existingRow.net_fee) || 0,
          admissionFeePaid: Number(existingRow.admission_fee_paid) || 0,
          feeDue: Number(existingRow.fee_due) || 0,
          paymentPlan: existingRow.payment_plan,
          status: existingRow.status,
          counselor: existingRow.counselor,
          notes: existingRow.notes,
          student_name: existingRow.student_name,
          admission_no: existingRow.admission_no,
          application_no: existingRow.application_no
        }
      });
    }

    const countRes = await dbQuery(req, 'SELECT COALESCE(MAX(id), 0) AS max_id FROM admissions');
    const nextSeq = String(Number(countRes.rows[0].max_id) + 1).padStart(4, '0');
    const admissionNo = req.body.admissionNo || `ADM-2026-${nextSeq}`;
    const applicationNo = req.body.applicationNo || `APP-2026-${nextSeq}`;

    const numTotalFee = Number(totalCourseFee) || 0;
    const numDiscount = Number(discount) || 0;
    const numNetFee = Math.max(0, numTotalFee - numDiscount);
    const numPaid = Number(admissionFeePaid) || 0;
    const numDue = Math.max(0, numNetFee - numPaid);

    const admResult = await dbQuery(req, 
      `INSERT INTO admissions (admission_no, application_no, student_name, phone, email, guardian_name, guardian_phone, address, course, batch, duration, admission_date, total_course_fee, discount, discount_reason, net_fee, admission_fee_paid, fee_due, payment_plan, status, counselor, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
       RETURNING *`,
      [admissionNo, applicationNo, studentName, phone, email, guardianName, guardianPhone, address, course, batch, duration, admissionDate, numTotalFee, numDiscount, discountReason, numNetFee, numPaid, numDue, paymentPlan, status, counselor, notes]
    );

    const stuCountRes = await dbQuery(req, 'SELECT COALESCE(MAX(id), 0) AS max_id FROM students');
    const stuSeq = String(Number(stuCountRes.rows[0].max_id) + 1).padStart(4, '0');
    const studentIdCode = req.body.studentId || `STU-2026-${stuSeq}`;
    const nameParts = studentName.trim().split(' ');
    const firstName = nameParts[0];
    const lastName = nameParts.slice(1).join(' ') || '';

    const stuResult = await dbQuery(req, 
      `INSERT INTO students (student_id_code, first_name, last_name, email, phone, guardian_name, guardian_phone, address, admission_no, course, date, enrollment_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (student_id_code) DO NOTHING
       RETURNING id`,
      [studentIdCode, firstName, lastName, email, phone, guardianName, guardianPhone, address, admissionNo, course || null, admissionDate || new Date().toISOString().split('T')[0], 'Active']
    );

    const studentDbId = stuResult.rows[0]?.id;
    let enrollmentId = null;
    if (studentDbId) {
      let courseId = null;
      let batchId = null;
      if (course) {
        const cRes = await dbQuery(req, 'SELECT id FROM courses WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1', [course]);
        courseId = cRes.rows[0]?.id || null;
      }
      if (batch) {
        const bRes = await dbQuery(req, 'SELECT id FROM batches WHERE LOWER(TRIM(batch_name)) = LOWER(TRIM($1)) LIMIT 1', [batch]);
        batchId = bRes.rows[0]?.id || null;
      }
      const enrollResult = await dbQuery(req, 
        `INSERT INTO enrollments (student_id, course_id, batch_id, total_fee, discount, paid_fee, due_fee, enrollment_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [studentDbId, courseId, batchId, numTotalFee, numDiscount, numPaid, numDue, admissionDate, numDue === 0 ? 'Enrolled' : 'Fee Pending']
      );
      enrollmentId = enrollResult.rows[0]?.id;
    }

    let admissionReceiptNo = null;
    if (numPaid > 0) {
      const feeCountRes = await dbQuery(req, 'SELECT COUNT(*) FROM fee_payments');
      const rcpSeq = String(Number(feeCountRes.rows[0].count) + 1).padStart(4, '0');
      admissionReceiptNo = `RCP-2026-${rcpSeq}`;
      const conflictClause = enrollmentId
        ? `ON CONFLICT (enrollment_id) WHERE enrollment_id IS NOT NULL DO UPDATE SET
             receipt_no = EXCLUDED.receipt_no,
             fees_paid = EXCLUDED.fees_paid,
             total_fees = EXCLUDED.total_fees,
             remaining_fees = EXCLUDED.remaining_fees,
             payment_mode = EXCLUDED.payment_mode,
             payment_date = now(),
             received_by = EXCLUDED.received_by,
             notes = EXCLUDED.notes,
             student_id_code_snapshot = EXCLUDED.student_id_code_snapshot,
             student_name_snapshot = EXCLUDED.student_name_snapshot,
             course_snapshot = EXCLUDED.course_snapshot`
        : `ON CONFLICT (receipt_no) DO NOTHING`;

      await dbQuery(
        req,
        `INSERT INTO fee_payments (
           enrollment_id, receipt_no, fees_paid, total_fees, remaining_fees, payment_mode, received_by, notes,
           student_id_code_snapshot, student_name_snapshot, course_snapshot
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ${conflictClause}`,
        [enrollmentId, admissionReceiptNo, numPaid, numNetFee, numDue, 'UPI / Bank', counselor || 'Admissions Desk', 'ADMISSION-PAYMENT', studentIdCode, studentName, course]
      );
    }

    const leadIdParam = Number.isInteger(Number(req.body.leadId)) && Number(req.body.leadId) > 0
      ? Number(req.body.leadId)
      : null;
    if (leadIdParam || cleanLast10 || studentName) {
      await dbQuery(
        req,
        `UPDATE leads
         SET lead_status = 'Lead Confirmed (Admitted)',
             priority = 'Admitted',
             priority_updated_at = CASE
               WHEN LOWER(TRIM(COALESCE(priority, ''))) <> 'admitted' THEN NOW()
               ELSE priority_updated_at
             END,
             next_follow_up_date = NULL,
             converted_at = COALESCE(converted_at, now())
         WHERE deleted_at IS NULL
           AND (
             ($1::int IS NOT NULL AND id = $1)
             OR ($2 <> '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)
             OR ($1::int IS NULL AND $2 = '' AND $3 <> '' AND full_name IS NOT NULL AND LOWER(TRIM(full_name)) = LOWER(TRIM($3)))
           )`,
        [leadIdParam, cleanLast10 || '', studentName || '']
      ).catch(e => console.warn('Lead status update error upon admission:', e.message));
    }

    const admRow = admResult.rows[0];
    await recordAudit(pool, {
      actor: req.user,
      action: 'admission_created',
      entityType: 'admissions',
      entityId: admRow?.id,
      changes: { admissionNo: admRow?.admission_no, course, netFee: numNetFee, paidNow: numPaid },
      req,
    });

    try {
      const admMeta = {
        admissionId: admRow.id,
        admissionNo: admRow.admission_no,
        studentId: studentDbId || null,
        studentName: admRow.student_name,
        phone: admRow.phone,
        course: admRow.course,
        batch: admRow.batch,
      };
      const isLeadConversion = Boolean(req.body.leadId || cleanLast10);
      if (isLeadConversion) {
        await createNotification({
          type: 'admission',
          title: `Lead converted into admission: ${admRow.student_name}`,
          description: `${admRow.course} (${admRow.admission_no})${admRow.batch ? ` • Batch: ${admRow.batch}` : ''}`,
          category: 'Leads & Admissions',
          related_id: admRow.id,
          entity_type: 'admission',
          event_key: `lead_converted:${req.body.leadId || admRow.admission_no}`,
          metadata: admMeta,
        });
      } else {
        await createNotification({
          type: 'admission',
          title: `New admission recorded: ${admRow.student_name}`,
          description: `${admRow.course} (${admRow.admission_no})${admRow.batch ? ` • Batch: ${admRow.batch}` : ''}`,
          category: 'Leads & Admissions',
          related_id: admRow.id,
          entity_type: 'admission',
          event_key: `admission_recorded:${admRow.admission_no}`,
          metadata: admMeta,
        });
      }
      if (numPaid > 0) {
        const payKeySuffix = admissionReceiptNo || admRow.admission_no;
        if (numDue > 0) {
          await createNotification({
            type: 'payment',
            title: `Partial payment received: ₹${formatINR(numPaid)} from ${admRow.student_name}`,
            description: `Admission payment recorded for ${admRow.course}. Remaining due: ₹${formatINR(numDue)}.`,
            category: 'Fees & Payment',
            related_id: studentDbId || admRow.id,
            entity_type: 'fee',
            event_key: `payment_partial:${payKeySuffix}`,
            metadata: { ...admMeta, receiptNo: admissionReceiptNo, amount: numPaid, remainingDue: numDue },
          });
        } else {
          await createNotification({
            type: 'payment',
            title: `Payment received: ₹${formatINR(numPaid)} from ${admRow.student_name}`,
            description: `Full fee payment cleared for ${admRow.course}.`,
            category: 'Fees & Payment',
            related_id: studentDbId || admRow.id,
            entity_type: 'fee',
            event_key: `payment_received:${payKeySuffix}`,
            metadata: { ...admMeta, receiptNo: admissionReceiptNo, amount: numPaid, remainingDue: 0 },
          });
        }
      }

      if (enrollmentId) {
        await syncEnrollmentFeeNotificationsById(enrollmentId);
      }

      if (admRow.course || admRow.batch) {
        await notifyTrainerStudentEnrolled({
          studentId: studentDbId || null,
          studentIdCode,
          studentName: admRow.student_name,
          courseName: admRow.course,
          batchName: admRow.batch,
          admissionNo: admRow.admission_no,
        });
      }
      if (admRow.batch) {
        await checkAndNotifyTrainerBatchFull({ batchName: admRow.batch });
      }
    } catch (notifErr) {
      console.warn('Admission notification warning:', notifErr.message);
    }

    if (studentDbId) {
      await notifyStudent({
        studentId: studentDbId,
        type: 'admission',
        title: `Admission Confirmed: ${admRow.course}`,
        description: `Welcome ${admRow.student_name}! Your admission (${admRow.admission_no}) for ${admRow.course}${admRow.batch ? ` • Batch: ${admRow.batch}` : ''} is confirmed.`,
        category: 'Admissions',
        related_id: admRow.id,
        entity_type: 'admission',
        event_key: `stu_admission:${studentDbId}:${admRow.admission_no}`,
        metadata: { admissionNo: admRow.admission_no, course: admRow.course, batch: admRow.batch },
      });

      if (admRow.course || admRow.batch) {
        await notifyStudent({
          studentId: studentDbId,
          type: 'course_assigned',
          title: `Course & Batch Assigned: ${admRow.course}`,
          description: `You are enrolled in ${admRow.course}${admRow.batch ? ` (Batch: ${admRow.batch})` : ''}.`,
          category: 'Academics',
          related_id: enrollmentId || admRow.id,
          entity_type: 'course',
          event_key: `stu_course_assign:${studentDbId}:${admRow.admission_no}`,
          metadata: { courseName: admRow.course, batchName: admRow.batch },
        });
      }

      if (numPaid > 0) {
        await notifyStudent({
          studentId: studentDbId,
          type: 'payment',
          title: `Payment Confirmed: ₹${formatINR(numPaid)}`,
          description: `Admission payment recorded for ${admRow.course}.${numDue > 0 ? ` Remaining balance: ₹${formatINR(numDue)}.` : ' Full fee paid.'}`,
          category: 'Fees & Payment',
          related_id: admRow.id,
          entity_type: 'fee',
          event_key: `stu_adm_payment:${studentDbId}:${admissionReceiptNo || admRow.admission_no}`,
          metadata: { amount: numPaid, remainingDue: numDue, course: admRow.course },
        });
      }
    }

    if (studentDbId) {
      try {
        await provisionStudentAccountAndSendActivation({
          studentId: studentDbId,
          email: email || admRow?.email,
          name: studentName || admRow?.student_name,
          studentIdCode,
          admissionNo: admRow?.admission_no || admissionNo,
          course: course || admRow?.course || '',
          actor: req.user,
          req,
        });
      } catch (accErr) {
        console.warn('Student account provisioning warning:', accErr.message);
      }
    }

    if (studentDbId && email) {
      try {
        const welcomeRes = await sendStudentWelcomeEmail({
          toEmail: email,
          studentName,
          studentIdCode,
          admissionNo,
          course,
          batch,
          paidAmount: numPaid,
          dueAmount: numDue,
          paymentPlan,
          studentId: studentDbId,
        });
        if (welcomeRes?.sent) {
          console.log(`✉️ Brevo student welcome email sent to ${email} (messageId: ${welcomeRes.messageId || 'n/a'})`);
        } else if (!welcomeRes?.skipped) {
          console.warn(`⚠️ Brevo student welcome email failed for ${email}: ${welcomeRes?.error || 'unknown error'}`);
        }
      } catch (emailErr) {
        console.warn('Student welcome email warning:', emailErr.message);
      }
    }

    // (WhatsApp Admission Confirmation is sent from App.jsx only, to prevent duplicate messages)

    const formattedAdm = {
      id: admRow.id,
      admissionNo: admRow.admission_no,
      applicationNo: admRow.application_no,
      studentName: admRow.student_name,
      phone: admRow.phone,
      email: admRow.email,
      guardianName: admRow.guardian_name,
      guardianPhone: admRow.guardian_phone,
      address: admRow.address,
      course: admRow.course,
      batch: admRow.batch,
      duration: admRow.duration,
      admissionDate: admRow.admission_date,
      totalCourseFee: Number(admRow.total_course_fee) || numTotalFee,
      discount: Number(admRow.discount) || numDiscount,
      discountReason: admRow.discount_reason,
      netFee: Number(admRow.net_fee) || numNetFee,
      admissionFeePaid: Number(admRow.admission_fee_paid) || numPaid,
      feeDue: Number(admRow.fee_due) || numDue,
      paymentPlan: admRow.payment_plan,
      status: admRow.status,
      counselor: admRow.counselor,
      notes: admRow.notes,
      student_name: admRow.student_name,
      admission_no: admRow.admission_no,
      application_no: admRow.application_no
    };

    res.status(201).json({
      success: true,
      admission: formattedAdm,
      message: 'Admission confirmed and student enrolled directly in PostgreSQL'
    });
  } catch (err) {
    console.error('Error inserting admission (falling back to memory):', err.message);
    const nextSeq = Math.floor(1000 + Math.random() * 9000);
    const studentName = req.body.studentName || req.body.student_name || req.body.name || 'Student';
    const phone = req.body.phone || '';
    const course = req.body.course || 'Full Stack Web Development (MERN)';
    const batch = req.body.batch || 'General Cohort';
    const numTotalFee = Number(req.body.totalCourseFee) || 45000;
    const numDiscount = Number(req.body.discount) || 0;
    const numNetFee = Math.max(0, numTotalFee - numDiscount);
    const numPaid = Number(req.body.admissionFeePaid) || 0;
    const numDue = Math.max(0, numNetFee - numPaid);
    const admissionNo = req.body.admissionNo || `ADM-2026-${nextSeq}`;

    // (WhatsApp Admission Confirmation is sent from App.jsx only, to prevent duplicate messages)

    const fallbackAdm = {
      id: Date.now(),
      admissionNo,
      applicationNo: req.body.applicationNo || `APP-2026-${nextSeq + 20}`,
      studentName,
      phone,
      email: req.body.email || '',
      guardianName: req.body.guardianName || '',
      guardianPhone: req.body.guardianPhone || '',
      address: req.body.address || '',
      course,
      batch,
      duration: req.body.duration || '16 Weeks',
      admissionDate: req.body.admissionDate || new Date().toISOString().split('T')[0],
      totalCourseFee: numTotalFee,
      discount: numDiscount,
      discountReason: req.body.discountReason || '',
      netFee: numNetFee,
      admissionFeePaid: numPaid,
      feeDue: numDue,
      paymentPlan: req.body.paymentPlan || '2 Installments (50/50)',
      status: req.body.status || 'Admission Confirmed',
      counselor: req.body.counselor || 'Admissions Desk',
      notes: req.body.notes || '',
      student_name: studentName,
      admission_no: admissionNo,
      application_no: req.body.applicationNo || `APP-2026-${nextSeq + 20}`
    };

    res.status(201).json({
      success: true,
      admission: fallbackAdm,
      message: 'Admission registered in memory fallback store'
    });
  }
});

app.delete('/api/admissions/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isNum = !isNaN(Number(id));

    let deletedAdmissions = [];
    try {
      let delAdmRes;
      if (isNum) {
        delAdmRes = await dbQuery(req, 
          `UPDATE admissions
           SET student_deleted = TRUE
           WHERE (id = $1 OR admission_no = $2)
             AND student_deleted IS NOT TRUE
           RETURNING id, admission_no, phone, student_name`,
          [Number(id), String(id)]
        );
      } else {
        delAdmRes = await dbQuery(req, 
          `UPDATE admissions
           SET student_deleted = TRUE
           WHERE admission_no = $1
             AND student_deleted IS NOT TRUE
           RETURNING id, admission_no, phone, student_name`,
          [String(id)]
        );
      }
      deletedAdmissions = delAdmRes.rows || [];

      for (const stu of deletedAdmissions) {
        const cleanAdmPhone = stu.phone ? String(stu.phone).replace(/\D/g, '').slice(-10) : '';
        const cleanAdmName = stu.student_name ? String(stu.student_name).trim() : '';
        const stuRes = await dbQuery(req, 
          `SELECT id FROM students
           WHERE deleted_at IS NULL
             AND (
               ($1::text IS NOT NULL AND admission_no = $1)
               OR ($2::text <> '' AND admission_no IS NULL AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)
             )`,
          [stu.admission_no || null, cleanAdmPhone]
        );
        for (const sRow of stuRes.rows) {
          await dbQuery(req, 'UPDATE enrollments SET deleted_at = COALESCE(deleted_at, NOW()) WHERE student_id = $1 AND deleted_at IS NULL', [sRow.id]).catch(() => null);
          await dbQuery(req, 'UPDATE students SET deleted_at = COALESCE(deleted_at, NOW()) WHERE id = $1 AND deleted_at IS NULL', [sRow.id]).catch(() => null);
        }

        // Automatically move the associated confirmed lead back to 'Lost'
        // with Cold priority and Cold follow-up date (+14 days)
        if (cleanAdmPhone || cleanAdmName) {
          const coldFollowUpDate = getAutoFollowUpDateTime('Cold');
          await dbQuery(
            req,
            `UPDATE leads
             SET lead_status = 'Lost',
                 converted_at = NULL,
                 priority = 'Cold',
                 priority_updated_at = CASE
                   WHEN LOWER(TRIM(COALESCE(priority, ''))) <> 'cold' THEN NOW()
                   ELSE priority_updated_at
                 END,
                 next_follow_up_date = $3
             WHERE deleted_at IS NULL
               AND LOWER(TRIM(COALESCE(lead_status, ''))) IN ('lead confirmed (admitted)', 'admitted', 'converted')
               AND (
                 ($1 <> '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1)
                 OR ($1 = '' AND $2 <> '' AND full_name IS NOT NULL AND LOWER(TRIM(full_name)) = LOWER(TRIM($2)))
               )`,
            [cleanAdmPhone, cleanAdmName, coldFollowUpDate]
          ).catch((e) => console.warn('Lead status update on admission delete warning:', e.message));
        }
        await recordAudit(pool, {
          actor: req.user,
          action: 'admission_deleted',
          entityType: 'admissions',
          entityId: stu.id,
          changes: { admissionNo: stu.admission_no },
          req,
        });
      }
    } catch (dbErr) {
      console.warn('PostgreSQL admission delete warning:', dbErr.message);
    }

    if (!process.env.VERCEL && fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const data = JSON.parse(raw);
        if (Array.isArray(data.admissions)) {
          data.admissions = data.admissions.filter(a =>
            String(a.id) !== String(id) &&
            String(a.admissionNo) !== String(id) &&
            String(a.admission_no) !== String(id)
          );
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        }
      } catch (fileErr) {
        console.warn('Could not update data_store.json on admission delete:', fileErr.message);
      }
    }

    res.json({ success: true, message: 'Admission deleted successfully' });
  } catch (err) {
    console.error('Error deleting admission:', err.message);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// ==========================================
// Students Endpoints (PostgreSQL)
// ==========================================
app.get('/api/students', async (req, res) => {
  try {
    await ensureStudentAuthTables();
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole ? await resolveEffectiveTrainerId(req.user) : null;
    const [result, accountsRes] = await Promise.all([
      dbQuery(req, `
      SELECT
        s.id,
        s.student_id_code AS "studentId",
        CONCAT_WS(' ', s.first_name, s.last_name) AS name,
        s.first_name AS "firstName",
        s.last_name AS "lastName",
        s.email,
        s.phone,
        s.guardian_name AS guardian,
        s.guardian_phone AS "guardianPhone",
        s.address,
        TO_CHAR(s.date_of_birth, 'YYYY-MM-DD') AS "dob",
        s.gender,
        s.qualification,
        s.college,
        s.passing_year AS "passingYear",
        COALESCE(s.admission_no, a.admission_no) AS "admissionNo",
        s.enrollment_status AS status,
        s.activation_email_status AS "activationEmailStatus",
        s.activation_email_sent_at AS "activationEmailSentAt",
        s.activation_email_error AS "activationEmailError",
        COALESCE(NULLIF(e.total_fee, 0), NULLIF(c.fee_amount, 0), NULLIF(ac.fee_amount, 0), NULLIF(a.total_course_fee, 0), 0) AS "feeTotal",
        COALESCE(e.paid_fee, a.admission_fee_paid, 0) AS "feePaid",
        COALESCE(
          e.due_fee,
          a.fee_due,
          GREATEST(0, COALESCE(NULLIF(e.total_fee, 0), NULLIF(c.fee_amount, 0), NULLIF(ac.fee_amount, 0), NULLIF(a.total_course_fee, 0), 0) - COALESCE(e.paid_fee, a.admission_fee_paid, 0)),
          0
        ) AS "feeDue",
        COALESCE(NULLIF(s.course, ''), c.name, a.course) AS course,
        COALESCE(b.batch_name, a.batch) AS batch,
        b.trainer_id AS "batchTrainerId",
        TO_CHAR(COALESCE(a.admission_date, s.date, e.enrollment_date, s.created_at::date), 'YYYY-MM-DD') AS date
      FROM students s
      LEFT JOIN enrollments e ON s.id = e.student_id
      LEFT JOIN courses c ON e.course_id = c.id
      LEFT JOIN batches b ON e.batch_id = b.id
      LEFT JOIN LATERAL (
        SELECT admission_no, admission_date, course, batch, total_course_fee, admission_fee_paid, fee_due
        FROM admissions
        WHERE admission_no = s.admission_no
           OR (s.phone IS NOT NULL AND s.phone <> '' AND phone = s.phone)
        ORDER BY (admission_no = s.admission_no) DESC, id DESC
        LIMIT 1
      ) a ON true
      LEFT JOIN LATERAL (
        SELECT fee_amount
        FROM courses
        WHERE LOWER(TRIM(name)) = LOWER(TRIM(COALESCE(NULLIF(s.course, ''), c.name, a.course)))
        LIMIT 1
      ) ac ON true
      ORDER BY s.id DESC
    `),
      withDbContext({ id: 0, role: 'director', trainer_id: null }, (client) =>
        client.query(
          `SELECT id, student_id, email, is_active, activated_at
           FROM crm_users
           WHERE role = 'student' AND student_id IS NOT NULL`
        )
      ).catch(() => ({ rows: [] })),
    ]);

    const accountByStudentId = new Map();
    for (const acc of accountsRes.rows || []) {
      if (acc.student_id != null) {
        accountByStudentId.set(Number(acc.student_id), acc);
      }
    }

    let trainerAssignedBatchSet = new Set();
    if (isTrainerRole && effectiveTrainerId) {
      const tRes = await dbQuery(req, 'SELECT assigned_batches FROM trainers WHERE id = $1 LIMIT 1', [effectiveTrainerId]);
      trainerAssignedBatchSet = new Set(
        (Array.isArray(tRes.rows[0]?.assigned_batches) ? tRes.rows[0].assigned_batches : [])
          .map(n => String(n || '').trim().toLowerCase())
          .filter(Boolean)
      );
    }

    const filteredRows = isTrainerRole
      ? (effectiveTrainerId
          ? result.rows.filter(
              (s) =>
                Number(s.batchTrainerId) === Number(effectiveTrainerId) ||
                (s.batch && trainerAssignedBatchSet.has(String(s.batch).trim().toLowerCase()))
            )
          : [])
      : result.rows;

    const students = filteredRows.map(s => {
      const acc = accountByStudentId.get(Number(s.id)) || null;
      const accountStatus = acc
        ? (acc.is_active ? 'Active' : 'Pending Activation')
        : 'Not Created';
      const rawEmailStatus = String(s.activationEmailStatus || '').trim().toLowerCase();
      const emailStatus =
        rawEmailStatus === 'sent'
          ? 'Sent'
          : rawEmailStatus === 'failed'
            ? 'Failed'
            : rawEmailStatus === 'skipped'
              ? 'Skipped'
              : acc
                ? 'Pending'
                : 'Not Sent';

      return {
        ...s,
        accountStatus,
        emailStatus,
        activationDate: acc?.activated_at || null,
        ...(isTrainerRole ? { feeTotal: 0, feePaid: 0, feeDue: 0 } : {}),
        feeStatus: isTrainerRole
          ? 'Active'
          : Number(s.feeTotal) === 0
            ? 'Not Enrolled'
            : Number(s.feeDue) === 0
              ? 'Paid'
              : Number(s.feePaid) > 0
                ? 'Partial'
                : 'Overdue'
      };
    });

    res.json({ success: true, count: students.length, data: students });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/students/:id/resend-activation', requireRole('director', 'counselor'), async (req, res) => {
  try {
    await ensureStudentAuthTables();
    const rawId = String(req.params.id || '').trim();
    const numId = Number(rawId);
    const isValidInt = Number.isInteger(numId) && numId > 0 && numId <= 2147483647;
    const bodyCode = String(req.body?.studentIdCode || '').trim();
    const bodyAdmNo = String(req.body?.admissionNo || '').trim();
    const bodyEmail = String(req.body?.email || '').trim().toLowerCase();

    const stuRes = await dbQuery(
      req,
      `SELECT id, student_id_code, first_name, last_name, email, admission_no, course
       FROM students
       WHERE ($1::int IS NOT NULL AND id = $1)
          OR ($2::text <> '' AND (student_id_code = $2 OR admission_no = $2))
          OR ($3::text <> '' AND student_id_code = $3)
          OR ($4::text <> '' AND admission_no = $4)
          OR ($5::text <> '' AND LOWER(TRIM(email)) = $5)
       ORDER BY
         CASE WHEN $1::int IS NOT NULL AND id = $1 THEN 0
              WHEN $3::text <> '' AND student_id_code = $3 THEN 1
              WHEN $4::text <> '' AND admission_no = $4 THEN 2
              ELSE 3 END,
         id DESC
       LIMIT 1`,
      [isValidInt ? numId : null, rawId, bodyCode, bodyAdmNo, bodyEmail]
    );

    const stu = stuRes.rows[0];
    if (!stu) {
      return res.status(404).json({ success: false, error: 'Student not found' });
    }

    const fullName = [stu.first_name, stu.last_name].filter(Boolean).join(' ').trim() || 'Student';
    const result = await provisionStudentAccountAndSendActivation({
      studentId: stu.id,
      email: stu.email,
      name: fullName,
      studentIdCode: stu.student_id_code || '',
      admissionNo: stu.admission_no || '',
      course: stu.course || '',
      actor: req.user,
      req,
      isResend: true,
    });

    if (result.alreadyActive) {
      return res.status(400).json({
        success: false,
        alreadyActive: true,
        error: 'This student account is already active.',
      });
    }

    if (!result.success) {
      const statusCode = result.emailStatus === 'skipped' ? 400 : 502;
      return res.status(statusCode).json({
        success: false,
        accountStatus: result.accountStatus || 'Pending Activation',
        emailStatus: result.emailStatus || 'failed',
        error: result.error || 'Failed to send activation email.',
      });
    }

    return res.json({
      success: true,
      message: `Activation email sent to ${stu.email}`,
      accountStatus: result.accountStatus,
      emailStatus: result.emailStatus,
    });
  } catch (err) {
    console.error('Resend student activation error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to resend activation email' });
  }
});

app.put('/api/students/:id', async (req, res) => {
  try {
    const paramId = req.params.id;
    const {
      name,
      firstName: inputFirstName,
      lastName: inputLastName,
      email,
      phone,
      guardian,
      guardianName,
      guardianPhone,
      address,
      dob,
      dateOfBirth,
      gender,
      qualification,
      college,
      passingYear,
      admissionNo,
      status,
      course,
      batch,
      date
    } = req.body;

    const effectiveName = (name || `${inputFirstName || ''} ${inputLastName || ''}`).trim();
    if (!effectiveName || effectiveName.length < 2) {
      return res.status(400).json({
        success: false,
        error: 'Student name is required and must contain at least 2 characters.'
      });
    }

    const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(-10) : '';
    if (!cleanPhone || cleanPhone.length < 10) {
      return res.status(400).json({
        success: false,
        error: 'A valid 10-digit mobile number is required.'
      });
    }

    const cleanEmail = email ? String(email).trim() : '';
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid email address.'
      });
    }

    const cleanGuardianPhone = guardianPhone ? String(guardianPhone).replace(/\D/g, '').slice(-10) : '';
    if (guardianPhone && cleanGuardianPhone.length > 0 && cleanGuardianPhone.length < 10) {
      return res.status(400).json({
        success: false,
        error: 'Guardian phone number must be a valid 10-digit number.'
      });
    }

    const cleanPassingYear = passingYear ? String(passingYear).trim() : '';
    if (cleanPassingYear && (!/^(19|20)\d{2}$/.test(cleanPassingYear) || Number(cleanPassingYear) < 1980 || Number(cleanPassingYear) > 2035)) {
      return res.status(400).json({
        success: false,
        error: 'Passing year must be a valid 4-digit year between 1980 and 2035.'
      });
    }

    const effectiveDob = (dob || dateOfBirth) ? String(dob || dateOfBirth).split('T')[0] : null;
    if (effectiveDob) {
      const birthDate = new Date(effectiveDob);
      const today = new Date();
      if (isNaN(birthDate.getTime()) || birthDate > today) {
        return res.status(400).json({
          success: false,
          error: 'Date of birth cannot be in the future.'
        });
      }
    }

    const nameParts = effectiveName.split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || effectiveName;
    const lastName = nameParts.slice(1).join(' ') || '';
    const effectiveGuardian = (guardian || guardianName || '').trim() || null;
    const effectiveAddress = (address || '').trim() || null;
    const effectiveGender = (gender || '').trim() || null;
    const effectiveQualification = (qualification || '').trim() || null;
    const effectiveCollege = (college || '').trim() || null;
    const effectiveAdmissionNo = (admissionNo || '').trim() || null;
    const effectiveStatus = (status || 'Active').trim();

    let checkStu = { rows: [] };
    const numId = Number(paramId);
    const isValidInt = Number.isInteger(numId) && numId > 0 && numId <= 2147483647;

    try {
      if (isValidInt) {
        checkStu = await dbQuery(req, 
          'SELECT * FROM students WHERE id = $1 OR student_id_code = $2 OR admission_no = $2',
          [numId, String(paramId)]
        );
      } else {
        checkStu = await dbQuery(req, 
          `SELECT * FROM students
           WHERE student_id_code = $1
              OR admission_no = $1
              OR (phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)
           LIMIT 1`,
          [String(paramId), cleanPhone]
        );
      }

      if (checkStu.rows.length === 0 && effectiveAdmissionNo) {
        checkStu = await dbQuery(req, 
          `SELECT * FROM students
           WHERE admission_no = $1
              OR (phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)
           LIMIT 1`,
          [effectiveAdmissionNo, cleanPhone]
        );
      }
    } catch (queryErr) {
      console.warn('Initial student search query error:', queryErr.message);
    }

    let studentDbId;
    let studentCode;

    const effectiveCourse = (course || '').trim() || null;
    const effectiveDate = date ? String(date).split('T')[0] : null;

    if (checkStu.rows.length === 0) {
      const stuCount = await dbQuery(req, 'SELECT COUNT(*) FROM students').catch(() => ({ rows: [{ count: 0 }] }));
      const seq = String(Number(stuCount.rows[0].count) + 1).padStart(4, '0');
      studentCode = req.body.studentId || (String(paramId).startsWith('STU-') ? paramId : `STU-2026-${seq}`);

      const insRes = await dbQuery(req, 
        `INSERT INTO students (
           student_id_code, first_name, last_name, email, phone,
           guardian_name, guardian_phone, address, date_of_birth, gender,
           qualification, college, passing_year, admission_no, course, date, enrollment_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING id, student_id_code`,
        [
          studentCode,
          firstName,
          lastName,
          cleanEmail || `${studentCode.toLowerCase()}@institute.local`,
          cleanPhone,
          effectiveGuardian,
          cleanGuardianPhone || null,
          effectiveAddress,
          effectiveDob,
          effectiveGender,
          effectiveQualification,
          effectiveCollege,
          cleanPassingYear || null,
          effectiveAdmissionNo,
          effectiveCourse,
          effectiveDate || new Date().toISOString().split('T')[0],
          effectiveStatus
        ]
      );
      studentDbId = insRes.rows[0]?.id;
    } else {
      studentDbId = checkStu.rows[0].id;
      studentCode = checkStu.rows[0].student_id_code;

      await dbQuery(req, 
        `UPDATE students
         SET
           first_name = $1,
           last_name = $2,
           email = $3,
           phone = $4,
           guardian_name = $5,
           guardian_phone = $6,
           address = $7,
           date_of_birth = $8,
           gender = $9,
           qualification = $10,
           college = $11,
           passing_year = $12,
           admission_no = $13,
           course = COALESCE($14, course),
           date = COALESCE($15::date, date),
           enrollment_status = $16
         WHERE id = $17`,
        [
          firstName,
          lastName,
          cleanEmail || checkStu.rows[0].email,
          cleanPhone,
          effectiveGuardian,
          cleanGuardianPhone || null,
          effectiveAddress,
          effectiveDob,
          effectiveGender,
          effectiveQualification,
          effectiveCollege,
          cleanPassingYear || null,
          effectiveAdmissionNo,
          effectiveCourse,
          effectiveDate,
          effectiveStatus,
          studentDbId
        ]
      );
    }

    if (course || batch) {
      let courseId = null;
      let batchId = null;
      if (course) {
        const cRes = await dbQuery(req, 'SELECT id FROM courses WHERE name = $1 LIMIT 1', [course]);
        courseId = cRes.rows[0]?.id || null;
      }
      if (batch) {
        const bRes = await dbQuery(req, 'SELECT id FROM batches WHERE batch_name = $1 LIMIT 1', [batch]);
        batchId = bRes.rows[0]?.id || null;
      }

      const enrCheck = await dbQuery(req, 'SELECT id FROM enrollments WHERE student_id = $1 LIMIT 1', [studentDbId]);
      if (enrCheck.rows.length > 0) {
        await dbQuery(req, 
          `UPDATE enrollments
           SET course_id = COALESCE($1, course_id),
               batch_id = COALESCE($2, batch_id)
           WHERE student_id = $3`,
          [courseId, batchId, studentDbId]
        );
      }
    }

    await dbQuery(req, 
      `UPDATE admissions
       SET student_name = $1,
           phone = $2,
           email = COALESCE(NULLIF($3, ''), email),
           guardian_name = COALESCE(NULLIF($4, ''), guardian_name),
           guardian_phone = COALESCE(NULLIF($5, ''), guardian_phone),
           address = COALESCE(NULLIF($6, ''), address),
           course = COALESCE(NULLIF($7, ''), course),
           batch = COALESCE(NULLIF($8, ''), batch),
           admission_date = COALESCE($12::date, admission_date)
       WHERE admission_no = $9
          OR admission_no = $10
          OR (phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $11)
          OR LOWER(student_name) = LOWER($1)`,
      [
        effectiveName,
        cleanPhone,
        cleanEmail,
        effectiveGuardian,
        cleanGuardianPhone,
        effectiveAddress,
        course || null,
        batch || null,
        effectiveAdmissionNo,
        studentCode,
        cleanPhone,
        effectiveDate
      ]
    ).catch(() => null);

    const updatedResult = await dbQuery(req, `
      SELECT
        s.id,
        s.student_id_code AS "studentId",
        CONCAT_WS(' ', s.first_name, s.last_name) AS name,
        s.first_name AS "firstName",
        s.last_name AS "lastName",
        s.email,
        s.phone,
        s.guardian_name AS guardian,
        s.guardian_phone AS "guardianPhone",
        s.address,
        TO_CHAR(s.date_of_birth, 'YYYY-MM-DD') AS "dob",
        s.gender,
        s.qualification,
        s.college,
        s.passing_year AS "passingYear",
        COALESCE(s.admission_no, a.admission_no) AS "admissionNo",
        s.enrollment_status AS status,
        COALESCE(e.total_fee, 0) AS "feeTotal",
        COALESCE(e.paid_fee, 0) AS "feePaid",
        COALESCE(e.due_fee, 0) AS "feeDue",
        COALESCE(NULLIF(s.course, ''), c.name, a.course) AS course,
        COALESCE(b.batch_name, a.batch) AS batch,
        TO_CHAR(COALESCE(a.admission_date, s.date, e.enrollment_date, s.created_at::date), 'YYYY-MM-DD') AS date
      FROM students s
      LEFT JOIN enrollments e ON s.id = e.student_id
      LEFT JOIN courses c ON e.course_id = c.id
      LEFT JOIN batches b ON e.batch_id = b.id
      LEFT JOIN admissions a ON (s.admission_no = a.admission_no OR s.phone = a.phone)
      WHERE s.id = $1
    `, [studentDbId]);

    const updatedRow = updatedResult.rows[0] || {};
    const updatedStudent = {
      ...updatedRow,
      feeStatus:
        Number(updatedRow.feeTotal) === 0
          ? 'Not Enrolled'
          : Number(updatedRow.feeDue) === 0
            ? 'Paid'
            : Number(updatedRow.feePaid) > 0
              ? 'Partial'
              : 'Overdue'
    };

    const prevStu = checkStu.rows[0] || null;
    const isNewStudent = !prevStu;
    const courseChanged = Boolean(course && (!prevStu || String(course).trim() !== String(prevStu.course || '').trim()));
    if (courseChanged) {
      await notifyTrainerStudentEnrolled({
        studentId: studentDbId || null,
        studentIdCode: updatedStudent.studentId || studentCode,
        studentName: updatedStudent.name || effectiveName,
        courseName: updatedStudent.course || course,
        batchName: updatedStudent.batch || batch || '',
        admissionNo: updatedStudent.admissionNo || effectiveAdmissionNo || '',
      });
    }
    if (batch) {
      await checkAndNotifyTrainerBatchFull({ batchName: updatedStudent.batch || batch });
    }
    const keyAcademicChanged =
      !prevStu ||
      (course && String(course).trim() !== String(prevStu.course || '').trim()) ||
      (effectiveStatus && String(effectiveStatus).trim() !== String(prevStu.enrollment_status || '').trim()) ||
      Boolean(batch);
    const stuTargetEmail = updatedStudent.email || cleanEmail;
    if (keyAcademicChanged && isDeliverableEmail(stuTargetEmail)) {
      try {
        await sendStudentUpdateEmail({
          toEmail: stuTargetEmail,
          studentName: updatedStudent.name || effectiveName,
          studentIdCode: updatedStudent.studentId || studentCode,
          subject: isNewStudent
            ? `Welcome to EduPulse Academy — ${updatedStudent.course || 'Student Registration'}`
            : `Student Record Updated — ${updatedStudent.name || effectiveName}`,
          heading: isNewStudent ? 'Student Registration Confirmed' : 'Student Profile & Enrollment Update',
          introText: isNewStudent
            ? 'Your student registration has been recorded in EduPulse Academy.'
            : 'Your student profile or enrollment details have been updated.',
          details: [
            ...(updatedStudent.course ? [{ label: 'Course', value: updatedStudent.course }] : []),
            ...(updatedStudent.batch ? [{ label: 'Batch', value: updatedStudent.batch }] : []),
            ...(updatedStudent.status ? [{ label: 'Status', value: updatedStudent.status }] : []),
          ],
          emailType: isNewStudent ? 'student_welcome' : 'student_profile_update',
          studentId: studentDbId || studentCode,
        });
      } catch (emailErr) {
        console.warn('Student update email warning:', emailErr.message);
      }
    }

    res.json({
      success: true,
      message: 'Student details updated successfully',
      data: updatedStudent,
      student: updatedStudent
    });
  } catch (err) {
    console.error('Error updating student:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.delete('/api/students/:id', async (req, res) => {
  try {
    const paramId = req.params.id;
    const numId = Number(paramId);
    const isValidInt = Number.isInteger(numId) && numId > 0 && numId <= 2147483647;

    let deletedRows = [];
    try {
      let delRes;
      if (isValidInt) {
        delRes = await dbQuery(req, 
          `UPDATE students
           SET deleted_at = COALESCE(deleted_at, NOW())
           WHERE (id = $1 OR student_id_code = $2 OR admission_no = $2)
             AND deleted_at IS NULL
           RETURNING *`,
          [numId, String(paramId)]
        );
      } else {
        delRes = await dbQuery(req, 
          `UPDATE students
           SET deleted_at = COALESCE(deleted_at, NOW())
           WHERE (student_id_code = $1 OR admission_no = $1)
             AND deleted_at IS NULL
           RETURNING *`,
          [String(paramId)]
        );
      }
      deletedRows = delRes.rows || [];

      for (const stu of deletedRows) {
        await dbQuery(req,
          `UPDATE enrollments
           SET deleted_at = COALESCE(deleted_at, NOW())
           WHERE student_id = $1 AND deleted_at IS NULL`,
          [stu.id]
        ).catch(() => null);

        const cleanStuPhone = stu.phone ? String(stu.phone).replace(/\D/g, '').slice(-10) : '';
        if (stu.admission_no || cleanStuPhone) {
          await dbQuery(req, 
            `UPDATE admissions
             SET student_deleted = TRUE
             WHERE ($1::text IS NOT NULL AND admission_no = $1)
                OR ($2::text <> '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)`,
            [stu.admission_no || null, cleanStuPhone]
          );
        }
        await recordAudit(pool, {
          actor: req.user,
          action: 'student_deleted',
          entityType: 'students',
          entityId: stu.id,
          changes: { studentIdCode: stu.student_id_code, admissionNo: stu.admission_no },
          req,
        });
      }
    } catch (dbErr) {
      console.error('PostgreSQL student delete error:', dbErr.message);
      return res.status(500).json({ success: false, error: 'Failed to delete student' });
    }

    res.json({
      success: true,
      deletedCount: deletedRows.length,
      message: 'Student deleted successfully'
    });
  } catch (err) {
    console.error('Error deleting student:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// ==========================================
// Fees Endpoints (PostgreSQL)
// ==========================================
app.get('/api/fees', async (req, res) => {
  try {
    const result = await dbQuery(req, 'SELECT *, fees_paid AS amount FROM fee_payments ORDER BY id DESC');
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/fees', async (req, res) => {
  let resolvedStudent = null;
  const { receiptNo, amount, mode, collectedBy, studentId, studentName, transactionId, status } = req.body || {};
  const numAmount = Number(amount) || 0;

  try {
    const numStuId = Number(studentId);
    const isIntStuId = Number.isInteger(numStuId) && numStuId > 0 && numStuId <= 2147483647;
    if (studentId || studentName) {
      const stuRes = await dbQuery(
        req,
        `SELECT
           s.id AS student_db_id,
           s.student_id_code,
           s.admission_no,
           CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
           COALESCE(
             NULLIF(s.email, ''),
             (SELECT email FROM admissions adm
              WHERE (s.admission_no IS NOT NULL AND adm.admission_no = s.admission_no)
                 OR (s.phone IS NOT NULL AND adm.phone = s.phone)
              ORDER BY id DESC LIMIT 1)
           ) AS student_email,
           COALESCE(NULLIF(s.course, ''), c.name) AS course,
           e.id AS enrollment_id,
           COALESCE(NULLIF(e.total_fee, 0), c.fee_amount, 0) AS total_fee,
           COALESCE(e.discount, 0) AS discount,
           COALESCE(e.paid_fee, 0) AS paid_fee,
           COALESCE(e.due_fee, 0) AS due_fee
         FROM students s
         LEFT JOIN enrollments e ON s.id = e.student_id AND e.deleted_at IS NULL
         LEFT JOIN courses c ON e.course_id = c.id
         WHERE s.deleted_at IS NULL
           AND (
             ($1::text <> '' AND s.student_id_code = $1)
             OR ($2::int IS NOT NULL AND s.id = $2)
             OR ($1::text = '' AND $3::text <> '' AND LOWER(TRIM(CONCAT_WS(' ', s.first_name, s.last_name))) = LOWER(TRIM($3)))
           )
         ORDER BY e.id DESC NULLS LAST
         LIMIT 1`,
        [studentId ? String(studentId).trim() : '', isIntStuId ? numStuId : null, studentName ? String(studentName).trim() : '']
      );
      resolvedStudent = stuRes.rows[0] || null;
    }

    const effectiveStudentName = (resolvedStudent?.student_name || studentName || 'Student').trim();
    const effectiveStudentCode = resolvedStudent?.student_id_code || (studentId ? String(studentId) : '');
    const effectiveCourse = resolvedStudent?.course || req.body?.course || 'Tuition Fee';
    const enrollmentId = resolvedStudent?.enrollment_id || null;
    const rawStatus = String(status || 'Success').trim().toLowerCase();
    const isExplicitFailure = ['failed', 'fail', 'error', 'declined', 'rejected'].includes(rawStatus);

    if (isExplicitFailure || numAmount <= 0 || (enrollmentId && numAmount > Number(resolvedStudent.due_fee || 0) + 0.01)) {
      const failReason = isExplicitFailure
        ? `Payment status was ${status || 'Failed'} via ${mode || 'UPI'}.`
        : numAmount <= 0
          ? 'Payment amount must be greater than ₹0.'
          : `Payment amount ₹${formatINR(numAmount)} exceeds remaining fee due ₹${formatINR(resolvedStudent.due_fee)}.`;

      await createNotification({
        type: 'payment',
        title: `Payment failed for ${effectiveStudentName}`,
        description: `${failReason}${effectiveCourse ? ` (${effectiveCourse})` : ''}`,
        category: 'Fees & Payment',
        related_id: resolvedStudent?.student_db_id || null,
        entity_type: 'fee',
        metadata: {
          studentId: resolvedStudent?.student_db_id || null,
          studentIdCode: effectiveStudentCode,
          studentName: effectiveStudentName,
          course: effectiveCourse,
          amount: numAmount,
          mode: mode || 'UPI',
          status: 'Failed'
        }
      }).catch(() => null);

      const failEmail = resolvedStudent?.student_email || req.body?.email || '';
      if (isExplicitFailure && isDeliverableEmail(failEmail)) {
        await sendStudentUpdateEmail({
          toEmail: failEmail,
          studentName: effectiveStudentName,
          studentIdCode: effectiveStudentCode,
          subject: `Fee Payment Unsuccessful — ${effectiveCourse}`,
          heading: 'Fee Payment Notice',
          introText: `We noticed an unsuccessful fee payment attempt of ₹${formatINR(numAmount)} for ${effectiveCourse}.`,
          details: [
            { label: 'Course', value: effectiveCourse },
            { label: 'Amount', value: `₹${formatINR(numAmount)}` },
            { label: 'Payment Mode', value: mode || 'UPI' },
            { label: 'Details', value: failReason },
          ],
          emailType: 'fee_payment_failed',
          studentId: resolvedStudent?.student_db_id || effectiveStudentCode,
        }).catch((emailErr) => console.warn('Fee failure email warning:', emailErr.message));
      }

      return res.status(400).json({ success: false, message: failReason });
    }

    const countRes = await dbQuery(req, 'SELECT COUNT(*) FROM fee_payments');
    const rcpSeq = String(Number(countRes.rows[0].count) + 1).padStart(4, '0');
    const rNo = receiptNo || `RCP-2026-${rcpSeq}`;

    let afterPaid = Math.max(0, Number(resolvedStudent?.paid_fee || 0) + numAmount);
    let afterDue = Math.max(0, Number(resolvedStudent?.due_fee || 0) - numAmount);
    let effectiveTotalFees = Math.max(
      0,
      Number(resolvedStudent?.total_fee || 0) - Number(resolvedStudent?.discount || 0)
    ) || (afterPaid + afterDue);

    if (enrollmentId) {
      const updRes = await dbQuery(
        req,
        `UPDATE enrollments
         SET paid_fee = paid_fee + $1,
             due_fee = GREATEST(0, due_fee - $1),
             status = CASE WHEN GREATEST(0, due_fee - $1) <= 0 THEN 'Enrolled' ELSE 'Fee Pending' END
         WHERE id = $2
         RETURNING paid_fee, due_fee, total_fee, discount`,
        [numAmount, enrollmentId]
      );
      if (updRes.rows[0]) {
        afterPaid = Number(updRes.rows[0].paid_fee) || afterPaid;
        afterDue = Number(updRes.rows[0].due_fee) || 0;
        const netFromEnroll = Math.max(0, (Number(updRes.rows[0].total_fee) || 0) - (Number(updRes.rows[0].discount) || 0));
        if (netFromEnroll > 0) effectiveTotalFees = netFromEnroll;
      }

      if (resolvedStudent?.admission_no) {
        await dbQuery(
          req,
          `UPDATE admissions
           SET fee_due = $1,
               status = CASE WHEN $1 <= 0 THEN 'Admission Confirmed' ELSE status END
           WHERE admission_no = $2`,
          [afterDue, resolvedStudent.admission_no]
        ).catch(() => null);
      }
    }

    const upsertConflictClause = enrollmentId
      ? `ON CONFLICT (enrollment_id) WHERE enrollment_id IS NOT NULL DO UPDATE SET
           receipt_no = EXCLUDED.receipt_no,
           fees_paid = EXCLUDED.fees_paid,
           total_fees = EXCLUDED.total_fees,
           remaining_fees = EXCLUDED.remaining_fees,
           payment_mode = EXCLUDED.payment_mode,
           payment_date = now(),
           received_by = EXCLUDED.received_by,
           notes = EXCLUDED.notes,
           student_id_code_snapshot = EXCLUDED.student_id_code_snapshot,
           student_name_snapshot = EXCLUDED.student_name_snapshot,
           course_snapshot = EXCLUDED.course_snapshot`
      : effectiveStudentCode
        ? `ON CONFLICT (student_id_code_snapshot) WHERE enrollment_id IS NULL AND student_id_code_snapshot IS NOT NULL DO UPDATE SET
             receipt_no = EXCLUDED.receipt_no,
             fees_paid = COALESCE(fee_payments.fees_paid, 0) + EXCLUDED.fees_paid,
             total_fees = COALESCE(fee_payments.total_fees, EXCLUDED.total_fees),
             remaining_fees = GREATEST(0, COALESCE(fee_payments.remaining_fees, EXCLUDED.total_fees) - EXCLUDED.fees_paid),
             payment_mode = EXCLUDED.payment_mode,
             payment_date = now(),
             received_by = EXCLUDED.received_by,
             notes = EXCLUDED.notes,
             student_name_snapshot = EXCLUDED.student_name_snapshot,
             course_snapshot = EXCLUDED.course_snapshot`
        : '';

    const result = await dbQuery(
      req,
      `INSERT INTO fee_payments (
         receipt_no, fees_paid, total_fees, remaining_fees, payment_mode, received_by, enrollment_id, notes,
         student_id_code_snapshot, student_name_snapshot, course_snapshot
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ${upsertConflictClause}
       RETURNING *`,
      [
        rNo,
        enrollmentId ? afterPaid : numAmount,
        effectiveTotalFees,
        afterDue,
        mode || 'UPI',
        collectedBy || 'Finance Desk',
        enrollmentId,
        transactionId || null,
        effectiveStudentCode || null,
        effectiveStudentName || null,
        effectiveCourse || null
      ]
    );

    await recordAudit(pool, {
      actor: req.user,
      action: 'fee_payment_recorded',
      entityType: 'fee_payments',
      entityId: result.rows[0]?.id,
      changes: { receiptNo: rNo, amount: numAmount, mode: mode || 'UPI', studentId: effectiveStudentCode },
      req,
    });

    try {
      const payMeta = {
        studentId: resolvedStudent?.student_db_id || null,
        studentIdCode: effectiveStudentCode,
        studentName: effectiveStudentName,
        course: effectiveCourse,
        receiptNo: result.rows[0].receipt_no,
        amount: numAmount,
        remainingDue: afterDue,
        mode: mode || 'UPI'
      };

      if (afterDue > 0) {
        await createNotification({
          type: 'payment',
          title: `Partial payment received: ₹${formatINR(numAmount)} from ${effectiveStudentName}`,
          description: `Receipt ${result.rows[0].receipt_no} via ${mode || 'UPI'}. Remaining due: ₹${formatINR(afterDue)}.`,
          category: 'Fees & Payment',
          related_id: resolvedStudent?.student_db_id || null,
          entity_type: 'fee',
          event_key: `payment_partial:${result.rows[0].receipt_no}`,
          metadata: payMeta
        });
      } else {
        await createNotification({
          type: 'payment',
          title: `Payment received: ₹${formatINR(numAmount)} from ${effectiveStudentName}`,
          description: `Receipt ${result.rows[0].receipt_no} via ${mode || 'UPI'} cleared full balance for ${effectiveCourse}.`,
          category: 'Fees & Payment',
          related_id: resolvedStudent?.student_db_id || null,
          entity_type: 'fee',
          event_key: `payment_received:${result.rows[0].receipt_no}`,
          metadata: payMeta
        });
      }

      if (enrollmentId) {
        await syncEnrollmentFeeNotificationsById(enrollmentId);
      }
    } catch (notifErr) {
      console.warn('Fee payment notification warning:', notifErr.message);
    }

    let payStudentDbId = resolvedStudent?.student_db_id ? Number(resolvedStudent.student_db_id) : null;
    if (!payStudentDbId && effectiveStudentCode) {
      const sLookup = await dbQuery(
        req,
        `SELECT id FROM students WHERE student_id_code = $1 AND deleted_at IS NULL LIMIT 1`,
        [effectiveStudentCode]
      ).catch(() => ({ rows: [] }));
      if (sLookup.rows[0]?.id) payStudentDbId = Number(sLookup.rows[0].id);
    }

    if (payStudentDbId) {
      await notifyStudent({
        studentId: payStudentDbId,
        type: 'payment',
        title: `Payment Confirmed: ₹${formatINR(numAmount)}`,
        description: `Receipt ${result.rows[0].receipt_no} via ${mode || 'UPI'} for ${effectiveCourse}.${afterDue > 0 ? ` Remaining balance: ₹${formatINR(afterDue)}.` : ' Full fee cleared!'}`,
        category: 'Fees & Payment',
        related_id: result.rows[0].id,
        entity_type: 'fee',
        event_key: `stu_payment:${payStudentDbId}:${result.rows[0].receipt_no}:${Date.now()}`,
        metadata: { receiptNo: result.rows[0].receipt_no, amount: numAmount, remainingDue: afterDue, course: effectiveCourse },
      });
    }

    const receiptEmail = resolvedStudent?.student_email || req.body?.email || '';
    if (isDeliverableEmail(receiptEmail)) {
      try {
        await sendStudentFeePaymentEmail({
          toEmail: receiptEmail,
          studentName: effectiveStudentName,
          studentIdCode: effectiveStudentCode,
          receiptNo: result.rows[0].receipt_no,
          amountPaid: numAmount,
          remainingDue: afterDue,
          paymentMode: mode || 'UPI',
          course: effectiveCourse,
          studentId: resolvedStudent?.student_db_id || effectiveStudentCode,
        });
      } catch (emailErr) {
        console.warn('Fee payment receipt email warning:', emailErr.message);
      }
    }

    res.status(201).json({ success: true, receipt: result.rows[0], remainingDue: afterDue });
  } catch (err) {
    console.error('Fee payment error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to record fee payment' });
  }
});

// ==========================================
// Trainers Endpoints (PostgreSQL)
// ==========================================
app.get('/api/trainers', async (req, res) => {
  try {
    const result = await dbQuery(req, 'SELECT * FROM trainers ORDER BY id ASC');
    const trainers = result.rows.map(t => ({
      id: t.id,
      employeeId: t.employee_id,
      name: t.name,
      role: t.role,
      department: t.department,
      phone: t.phone,
      email: t.email,
      qualification: t.qualification,
      experience: t.experience,
      status: t.status,
      bio: t.bio,
      skills: Array.isArray(t.skills) ? t.skills : [],
      assignedCourses: Array.isArray(t.assigned_courses) ? t.assigned_courses : [],
      assignedBatches: Array.isArray(t.assigned_batches) ? t.assigned_batches : [],
      schedule: Array.isArray(t.schedule) ? t.schedule : [],
      joiningDate: t.joining_date
    }));
    res.json({ success: true, data: trainers });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/trainers', async (req, res) => {
  try {
    const {
      name, phone, email, role, department, qualification, experience, bio,
      status, skills, assignedCourses, assignedBatches, schedule, joiningDate, employeeId
    } = req.body;
    if (!name || !phone) return res.status(400).json({ success: false, message: 'Name and Phone required' });

    const countRes = await dbQuery(req, 'SELECT COUNT(*) FROM trainers');
    const nextSeq = String(Number(countRes.rows[0].count) + 1).padStart(3, '0');
    const empId = employeeId || `EMP-2026-${nextSeq}`;

    const safeSkills = JSON.stringify(Array.isArray(skills) ? skills : []);
    const safeCourses = JSON.stringify(Array.isArray(assignedCourses) ? assignedCourses : []);
    const safeBatches = JSON.stringify(Array.isArray(assignedBatches) ? assignedBatches : []);
    const safeSchedule = JSON.stringify(Array.isArray(schedule) ? schedule : []);

    const result = await dbQuery(req, 
      `INSERT INTO trainers (
         employee_id, name, role, department, phone, email, qualification, experience, bio,
         status, skills, assigned_courses, assigned_batches, schedule, joining_date
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb, $15)
       ON CONFLICT (employee_id) DO UPDATE SET
         name = EXCLUDED.name,
         phone = EXCLUDED.phone,
         email = EXCLUDED.email,
         role = EXCLUDED.role,
         department = EXCLUDED.department,
         qualification = EXCLUDED.qualification,
         experience = EXCLUDED.experience,
         bio = EXCLUDED.bio,
         status = EXCLUDED.status,
         skills = EXCLUDED.skills,
         assigned_courses = EXCLUDED.assigned_courses,
         assigned_batches = EXCLUDED.assigned_batches,
         schedule = EXCLUDED.schedule
       RETURNING *`,
      [
        empId, name, role || 'Technical Trainer', department || 'Academic Faculty',
        phone, email || '', qualification || '', experience || '', bio || '',
        status || 'Active', safeSkills, safeCourses, safeBatches, safeSchedule,
        joiningDate || new Date().toISOString().split('T')[0]
      ]
    );

    const t = result.rows[0];
    if (Array.isArray(assignedBatches)) {
      const lowerNames = assignedBatches.map(b => String(b || '').trim().toLowerCase()).filter(Boolean);
      if (lowerNames.length > 0) {
        await dbQuery(
          req,
          `UPDATE batches SET trainer_id = $1, instructor_name = $2
           WHERE deleted_at IS NULL AND LOWER(TRIM(batch_name)) = ANY($3::text[])`,
          [t.id, t.name, lowerNames]
        ).catch(err => console.warn('Sync trainer batches on create warning:', err.message));
      }
    }
    const trainerFormatted = {
      id: t.id,
      employeeId: t.employee_id,
      name: t.name,
      role: t.role,
      department: t.department,
      phone: t.phone,
      email: t.email,
      qualification: t.qualification,
      experience: t.experience,
      status: t.status,
      bio: t.bio,
      skills: Array.isArray(t.skills) ? t.skills : [],
      assignedCourses: Array.isArray(t.assigned_courses) ? t.assigned_courses : [],
      assignedBatches: Array.isArray(t.assigned_batches) ? t.assigned_batches : [],
      schedule: Array.isArray(t.schedule) ? t.schedule : [],
      joiningDate: t.joining_date
    };

    res.status(201).json({ success: true, trainer: trainerFormatted });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.put('/api/trainers/:id', async (req, res) => {
  try {
    const rawId = req.params.id;
    const numId = Number(rawId);
    const isValidInt = Number.isInteger(numId) && numId > 0 && numId <= 2147483647;

    const {
      name, phone, email, role, department, qualification, experience, bio,
      status, skills, assignedCourses, assignedBatches, schedule, employeeId
    } = req.body;

    const safeSkills = JSON.stringify(Array.isArray(skills) ? skills : []);
    const safeCourses = JSON.stringify(Array.isArray(assignedCourses) ? assignedCourses : []);
    const safeBatches = JSON.stringify(Array.isArray(assignedBatches) ? assignedBatches : []);
    const safeSchedule = JSON.stringify(Array.isArray(schedule) ? schedule : []);

    let result;
    if (isValidInt) {
      result = await dbQuery(req, 
        `UPDATE trainers SET
          name = COALESCE($1, name),
          phone = COALESCE($2, phone),
          email = COALESCE($3, email),
          role = COALESCE($4, role),
          department = COALESCE($5, department),
          qualification = COALESCE($6, qualification),
          experience = COALESCE($7, experience),
          bio = COALESCE($8, bio),
          status = COALESCE($9, status),
          skills = $10::jsonb,
          assigned_courses = $11::jsonb,
          assigned_batches = $12::jsonb,
          schedule = $13::jsonb
         WHERE id = $14 OR employee_id = $15 OR employee_id = $16
         RETURNING *`,
        [
          name, phone, email, role, department, qualification, experience, bio,
          status, safeSkills, safeCourses, safeBatches, safeSchedule,
          numId, String(rawId), employeeId || String(rawId)
        ]
      );
    } else {
      result = await dbQuery(req, 
        `UPDATE trainers SET
          name = COALESCE($1, name),
          phone = COALESCE($2, phone),
          email = COALESCE($3, email),
          role = COALESCE($4, role),
          department = COALESCE($5, department),
          qualification = COALESCE($6, qualification),
          experience = COALESCE($7, experience),
          bio = COALESCE($8, bio),
          status = COALESCE($9, status),
          skills = $10::jsonb,
          assigned_courses = $11::jsonb,
          assigned_batches = $12::jsonb,
          schedule = $13::jsonb
         WHERE employee_id = $14 OR employee_id = $15 OR phone = $2
         RETURNING *`,
        [
          name, phone, email, role, department, qualification, experience, bio,
          status, safeSkills, safeCourses, safeBatches, safeSchedule,
          String(rawId), employeeId || String(rawId)
        ]
      );
    }

    if (result.rows.length === 0) {
      const countRes = await dbQuery(req, 'SELECT COUNT(*) FROM trainers');
      const nextSeq = String(Number(countRes.rows[0].count) + 1).padStart(3, '0');
      const empId = employeeId || (String(rawId).startsWith('EMP-') ? rawId : `EMP-2026-${nextSeq}`);

      const insRes = await dbQuery(req, 
        `INSERT INTO trainers (
           employee_id, name, role, department, phone, email, qualification, experience, bio,
           status, skills, assigned_courses, assigned_batches, schedule
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb)
         RETURNING *`,
        [
          empId, name || 'Trainer', role || 'Technical Trainer', department || 'Academic Faculty',
          phone || '0000000000', email || '', qualification || '', experience || '', bio || '',
          status || 'Active', safeSkills, safeCourses, safeBatches, safeSchedule
        ]
      );
      result = insRes;
    }

    const t = result.rows[0];
    if (Array.isArray(assignedBatches)) {
      const lowerNames = assignedBatches.map(b => String(b || '').trim().toLowerCase()).filter(Boolean);
      if (lowerNames.length > 0) {
        await dbQuery(
          req,
          `UPDATE batches SET trainer_id = $1, instructor_name = $2
           WHERE deleted_at IS NULL AND LOWER(TRIM(batch_name)) = ANY($3::text[])`,
          [t.id, t.name, lowerNames]
        ).catch(err => console.warn('Sync trainer batches on update warning:', err.message));
        await dbQuery(
          req,
          `UPDATE batches SET trainer_id = NULL
           WHERE deleted_at IS NULL AND trainer_id = $1 AND NOT (LOWER(TRIM(batch_name)) = ANY($2::text[]))`,
          [t.id, lowerNames]
        ).catch(err => console.warn('Clear unassigned trainer batches warning:', err.message));
      } else {
        await dbQuery(
          req,
          `UPDATE batches SET trainer_id = NULL WHERE deleted_at IS NULL AND trainer_id = $1`,
          [t.id]
        ).catch(err => console.warn('Clear all trainer batches warning:', err.message));
      }
    }
    const trainerFormatted = {
      id: t.id,
      employeeId: t.employee_id,
      name: t.name,
      role: t.role,
      department: t.department,
      phone: t.phone,
      email: t.email,
      qualification: t.qualification,
      experience: t.experience,
      status: t.status,
      bio: t.bio,
      skills: Array.isArray(t.skills) ? t.skills : [],
      assignedCourses: Array.isArray(t.assigned_courses) ? t.assigned_courses : [],
      assignedBatches: Array.isArray(t.assigned_batches) ? t.assigned_batches : [],
      schedule: Array.isArray(t.schedule) ? t.schedule : [],
      joiningDate: t.joining_date
    };

    res.json({ success: true, trainer: trainerFormatted });
  } catch (err) {
    console.error('Error updating trainer:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.delete('/api/trainers/:id', async (req, res) => {
  try {
    const rawId = req.params.id;
    const numId = Number(rawId);
    const isValidInt = Number.isInteger(numId) && numId > 0 && numId <= 2147483647;

    if (isValidInt) {
      await dbQuery(req, 'DELETE FROM trainers WHERE id = $1 OR employee_id = $2', [numId, String(rawId)]);
    } else {
      await dbQuery(req, 'DELETE FROM trainers WHERE employee_id = $1', [String(rawId)]);
    }
    await recordAudit(pool, {
      actor: req.user,
      action: 'trainer_deleted',
      entityType: 'trainers',
      entityId: rawId,
      req,
    });
    res.json({ success: true, message: 'Trainer deleted successfully' });
  } catch (err) {
    console.error('Trainer delete error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to delete trainer' });
  }
});

// ----- Notification Router -----
async function resolveStudentDbIdForNotif(user) {
  if (!user) return null;
  if (user.student_id != null && Number.isInteger(Number(user.student_id)) && Number(user.student_id) > 0) {
    return Number(user.student_id);
  }
  const cleanEmail = String(user.email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const r = await pool.query(`SELECT id FROM students WHERE LOWER(email) = $1 ORDER BY id DESC LIMIT 1`, [cleanEmail]);
  return r.rows[0]?.id ? Number(r.rows[0].id) : null;
}

function getStudentNotifScopeClause(userId, studentDbId, startIndex = 1) {
  if (studentDbId) {
    return {
      vals: [userId, String(studentDbId)],
      sql: `(target_user_id = $${startIndex} OR (COALESCE(metadata->>'targetRole', '') = 'student' AND COALESCE(metadata->>'studentId', '') = $${startIndex + 1}))`,
    };
  }
  return {
    vals: [userId],
    sql: `target_user_id = $${startIndex}`,
  };
}

app.get('/api/notifications', async (req, res) => {
  try {
    const { filter, unread, sync } = req.query;
    await ensureNotificationsTable();
    try {
      await pool.query('ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_user_id INTEGER');
    } catch {}
    const isTrainerRole = String(req.user?.role || '').toLowerCase() === 'trainer';
    const isStudentRole = String(req.user?.role || '').toLowerCase() === 'student';
    if (!isTrainerRole && !isStudentRole) {
      await syncDueAndOverdueNotifications(sync === 'true');
    }

    const effectiveTrainerId = isTrainerRole ? await resolveEffectiveTrainerId(req.user).catch(() => null) : null;
    const effectiveStudentId = isStudentRole ? await resolveStudentDbIdForNotif(req.user).catch(() => null) : null;

    if (isStudentRole && effectiveStudentId) {
      await syncStudentFeeNotifications({ studentId: effectiveStudentId, userId: req.user.id });
    }

    const baseVals = [];
    let roleScopeSql = '';
    if (isTrainerRole) {
      baseVals.push(req.user.id);
      if (effectiveTrainerId) {
        baseVals.push(String(effectiveTrainerId));
        roleScopeSql = ` AND (target_user_id = $1 OR (COALESCE(metadata->>'targetRole', '') = 'trainer' AND COALESCE(metadata->>'trainerId', '') = $2))`;
      } else {
        roleScopeSql = ` AND target_user_id = $1`;
      }
    } else if (isStudentRole) {
      const scope = getStudentNotifScopeClause(req.user.id, effectiveStudentId, 1);
      baseVals.push(...scope.vals);
      roleScopeSql = ` AND ${scope.sql}`;
    } else {
      baseVals.push(req.user.id);
      roleScopeSql = ` AND (target_user_id IS NULL OR target_user_id = $1) AND COALESCE(metadata->>'targetRole', '') NOT IN ('trainer', 'student')`;
    }

    let sql = `SELECT * FROM notifications WHERE COALESCE(deleted, FALSE) = FALSE${roleScopeSql}`;
    const vals = [...baseVals];
    if (filter === 'leads_admissions') {
      sql += ` AND type IN ('lead', 'admission', 'demo')`;
    } else if (filter === 'fees_payment') {
      sql += ` AND type IN ('payment', 'overdue')`;
    } else if (filter && filter !== 'all') {
      vals.push(filter);
      sql += ` AND type = $${vals.length}`;
    }
    if (unread === 'true') {
      sql += ` AND read_at IS NULL`;
    }
    sql += ' ORDER BY created_at DESC, id DESC';
    const countSql = `SELECT COUNT(*)::int AS count FROM notifications WHERE COALESCE(deleted, FALSE) = FALSE AND read_at IS NULL${roleScopeSql}`;
    const [{ rows }, countRes] = await Promise.all([
      dbQuery(req, sql, vals),
      dbQuery(req, countSql, baseVals),
    ]);
    const unreadCount = Number(countRes.rows[0]?.count || 0);
    res.json({ success: true, data: rows, unreadCount });
  } catch (err) {
    console.error('Notifications fetch error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to load notifications' });
  }
});

app.patch('/api/notifications/read-all', async (req, res) => {
  try {
    const isStudentRole = String(req.user?.role || '').toLowerCase() === 'student';
    if (isStudentRole) {
      await ensureNotificationsTable();
      const studentDbId = await resolveStudentDbIdForNotif(req.user).catch(() => null);
      const scope = getStudentNotifScopeClause(req.user.id, studentDbId, 1);
      const { rows } = await pool.query(
        `UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE ${scope.sql} AND read_at IS NULL AND COALESCE(deleted, FALSE) = FALSE RETURNING *`,
        scope.vals
      );
      return res.json({ success: true, notifications: rows });
    }
    const updated = await markAllAsRead();
    res.json({ success: true, notifications: updated });
  } catch (err) {
    console.error('Notifications read-all error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to mark notifications as read' });
  }
});

app.patch('/api/notifications/:id/read', async (req, res) => {
  try {
    const isStudentRole = String(req.user?.role || '').toLowerCase() === 'student';
    if (isStudentRole) {
      await ensureNotificationsTable();
      const studentDbId = await resolveStudentDbIdForNotif(req.user).catch(() => null);
      const scope = getStudentNotifScopeClause(req.user.id, studentDbId, 2);
      const { rows } = await pool.query(
        `UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND ${scope.sql} RETURNING *`,
        [req.params.id, ...scope.vals]
      );
      if (!rows[0]) {
        return res.status(404).json({ success: false, message: 'Notification not found' });
      }
      return res.json({ success: true, notification: rows[0] });
    }
    const updated = await markAsRead(req.params.id);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }
    res.json({ success: true, notification: updated });
  } catch (err) {
    console.error('Notification mark read error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to mark notification as read' });
  }
});

app.delete('/api/notifications/read', async (req, res) => {
  try {
    const isStudentRole = String(req.user?.role || '').toLowerCase() === 'student';
    if (isStudentRole) {
      await ensureNotificationsTable();
      const studentDbId = await resolveStudentDbIdForNotif(req.user).catch(() => null);
      const scope = getStudentNotifScopeClause(req.user.id, studentDbId, 1);
      const { rows } = await pool.query(
        `UPDATE notifications SET deleted = TRUE WHERE ${scope.sql} AND read_at IS NOT NULL AND COALESCE(deleted, FALSE) = FALSE RETURNING *`,
        scope.vals
      );
      return res.json({ success: true, deletedCount: rows.length });
    }
    const cleared = await clearReadNotifications();
    res.json({ success: true, deletedCount: cleared.length });
  } catch (err) {
    console.error('Clear read notifications error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to clear read notifications' });
  }
});

app.delete('/api/notifications/:id', async (req, res) => {
  try {
    const isStudentRole = String(req.user?.role || '').toLowerCase() === 'student';
    if (isStudentRole) {
      await ensureNotificationsTable();
      const studentDbId = await resolveStudentDbIdForNotif(req.user).catch(() => null);
      const scope = getStudentNotifScopeClause(req.user.id, studentDbId, 2);
      const { rows } = await pool.query(
        `UPDATE notifications SET deleted = TRUE WHERE id = $1 AND ${scope.sql} RETURNING *`,
        [req.params.id, ...scope.vals]
      );
      if (!rows[0]) {
        return res.status(404).json({ success: false, message: 'Notification not found' });
      }
      return res.json({ success: true, notification: rows[0] });
    }
    const deleted = await deleteNotification(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }
    res.json({ success: true, notification: deleted });
  } catch (err) {
    console.error('Delete notification error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to delete notification' });
  }
});

app.post('/api/notifications/announcements', requireRole('director', 'counselor'), async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || req.body?.message || '').trim();
    if (!title || !description) {
      return res.status(400).json({ success: false, error: 'Title and description are required' });
    }
    const count = await notifyAllActiveStudents({
      title,
      description,
      eventKeyPrefix: `announcement:${Date.now()}`,
      metadata: { postedBy: req.user?.name || 'Administration' },
    });
    return res.status(201).json({ success: true, notifiedCount: count });
  } catch (err) {
    console.error('Create announcement notification error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to send announcement' });
  }
});

app.use((err, req, res, _next) => {
  if (err?.message === 'Origin not allowed by CORS') {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload too large' });
  }
  console.error('Unhandled API error:', err?.message || err);
  if (res.headersSent) return;
  return res.status(500).json({ error: 'Internal server error' });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`🚀 Institute CRM Backend Server running at http://localhost:${PORT}`);
    ensureTimelineTables().catch(() => null);
    ensureSocialTables().catch(() => null);
    ensureCollegeTables().catch(() => null);
    ensureEmailTables().catch(() => null);
    ensureDemoTables().catch(() => null);
    ensureScheduleTables().catch(() => null);
    ensureTrainerProfileColumns().catch(() => null);
    getWhatsAppModule()
      .then((wa) => wa?.initWhatsApp?.())
      .catch(() => null);
    setTimeout(() => {
      syncDueAndOverdueNotifications(true).catch(() => null);
    }, 2500);
    setInterval(() => {
      syncDueAndOverdueNotifications(true).catch(() => null);
    }, 15 * 60 * 1000);
     const purgeOldLeads = async () => {
      try {
        const purged = await pool.query(
          `DELETE FROM leads
           WHERE deleted_at IS NOT NULL
             AND deleted_at < NOW() - INTERVAL '30 days'
           RETURNING id`
        );
        if (purged.rowCount > 0) {
          console.log(`[AutoPurge] Deleted ${purged.rowCount} leads older than 30 days`);
          await recordAudit(pool, {
            actor: { id: null, email: 'system', role: 'system' },
            action: 'leads_auto_purged_after_30_days',
            entityType: 'leads',
            changes: { purgedCount: purged.rowCount, ids: purged.rows.map(r => r.id) },
          });
        }
      } catch (err) {
        console.error('[AutoPurge] error:', err.message);
      }
    };

    // Daily at 02:00 AM
    import('node-cron')
      .then(({ default: cron }) => {
        cron.schedule('0 2 * * *', purgeOldLeads);
      })
      .catch((err) => console.warn('[AutoPurge] cron unavailable:', err.message));

    // Optional: run once shortly after boot so stale rows don't linger
    setTimeout(() => {
      purgeOldLeads();
    }, 5000);
  });
}

export default app;
export { app };
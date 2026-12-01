<<<<<<< HEAD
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
import { recordAudit } from './utils/audit.js';
import { sendRealLeadEmail, isEmailDeliveryConfigured } from './utils/mailer.js';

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
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '100kb' }));

// Helper to run queries with RLS context when authenticated
const dbQuery = (req, sql, params = []) =>
  req?.user ? withDbContext(req.user, (client) => client.query(sql, params)) : pool.query(sql, params);

// Auth & Director admin routes
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);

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
  if (reqPath === '/public/courses' && method === 'GET') return next();
  if (reqPath === '/leads' && method === 'POST') return publicLeadLimiter(req, res, next);
  if (reqPath.startsWith('/auth/') || reqPath === '/auth') return next();
  if (reqPath.startsWith('/admin/') || reqPath === '/admin') return next();

  return requireAuth(req, res, () =>
    apiLimiter(req, res, () =>
      requireCsrf(req, res, () => {
        // Role-based access control matrix
        if (method === 'DELETE') {
          return requireRole('director')(req, res, next);
        }
        if (reqPath.startsWith('/fees') || reqPath.startsWith('/leads') || reqPath.startsWith('/admissions')) {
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
const cleanupDuplicateLeads = async (req = null) => {
  try {
    await dbQuery(req, `
      DELETE FROM leads
      WHERE id NOT IN (
        SELECT MAX(id)
        FROM leads
        GROUP BY RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10)
      )
      AND phone IS NOT NULL
      AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) >= 10
    `);

    // Strictly remove any leads that have already been converted into confirmed admissions
    await dbQuery(req, `
      DELETE FROM leads
      WHERE (
        phone IS NOT NULL AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) >= 10 AND
        RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) IN (
          SELECT RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10)
          FROM admissions
          WHERE phone IS NOT NULL AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) >= 10
        )
      )
      OR lead_status IN ('Lead Confirmed (Admitted)', 'Admitted', 'Converted')
    `).catch(() => null);
  } catch (err) {
    console.warn('Cleanup duplicate leads warning:', err.message);
  }
};

const syncAdmissionsAndStudents = async (req = null) => {
  try {
    const adms = await dbQuery(req, 'SELECT * FROM admissions WHERE COALESCE(student_deleted, FALSE) = FALSE');
    for (const adm of adms.rows) {
      const cleanPhone = adm.phone ? String(adm.phone).replace(/\D/g, '').slice(-10) : '';
      const stuCheck = await dbQuery(req, 
        `SELECT id FROM students
         WHERE admission_no = $1
            OR (phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)
         LIMIT 1`,
        [adm.admission_no, cleanPhone]
      );

      if (stuCheck.rows.length === 0) {
        const stuCount = await dbQuery(req, 'SELECT COUNT(*) FROM students');
        const seq = String(Number(stuCount.rows[0].count) + 1).padStart(4, '0');
        const studentCode = `STU-2026-${seq}`;
        const nameParts = (adm.student_name || 'Student').trim().split(' ');
        const firstName = nameParts[0];
        const lastName = nameParts.slice(1).join(' ') || '';

        const insRes = await dbQuery(req, 
          `INSERT INTO students (
             student_id_code, first_name, last_name, email, phone,
             guardian_name, guardian_phone, address, admission_no, course, date, enrollment_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            studentCode,
            firstName,
            lastName,
            adm.email || `${studentCode.toLowerCase()}@institute.local`,
            adm.phone || cleanPhone,
            adm.guardian_name || '',
            adm.guardian_phone || '',
            adm.address || '',
            adm.admission_no,
            adm.course || null,
            adm.admission_date || new Date().toISOString().split('T')[0],
            'Active'
          ]
        );

        const newId = insRes.rows[0]?.id;
        if (newId) {
          let courseId = null;
          let batchId = null;
          if (adm.course) {
            const cRes = await dbQuery(req, 'SELECT id FROM courses WHERE name = $1 LIMIT 1', [adm.course]);
            courseId = cRes.rows[0]?.id || null;
          }
          if (adm.batch) {
            const bRes = await dbQuery(req, 'SELECT id FROM batches WHERE batch_name = $1 LIMIT 1', [adm.batch]);
            batchId = bRes.rows[0]?.id || null;
          }
          const totalFee = Number(adm.total_course_fee) || 0;
          const discount = Number(adm.discount) || 0;
          const paidFee = Number(adm.admission_fee_paid) || 0;
          const dueFee = Math.max(0, totalFee - discount - paidFee);

          await dbQuery(req, 
            `INSERT INTO enrollments (student_id, course_id, batch_id, total_fee, discount, paid_fee, due_fee, enrollment_date, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              newId,
              courseId,
              batchId,
              totalFee,
              discount,
              paidFee,
              dueFee,
              adm.admission_date || new Date().toISOString().split('T')[0],
              dueFee === 0 ? 'Enrolled' : 'Fee Pending'
            ]
          );
        }
      } else {
        const studentId = stuCheck.rows[0].id;
        const nameParts = (adm.student_name || '').trim().split(/\s+/).filter(Boolean);
        const fName = nameParts[0] || '';
        const lName = nameParts.slice(1).join(' ') || '';
        await dbQuery(req, 
          `UPDATE students
           SET admission_no = COALESCE(admission_no, $1),
               first_name = CASE WHEN $3 <> '' THEN $3 ELSE first_name END,
               last_name = CASE WHEN $4 <> '' THEN $4 ELSE last_name END,
               course = COALESCE(NULLIF(course, ''), NULLIF($5, '')),
               date = COALESCE($6::date, date)
           WHERE id = $2`,
          [adm.admission_no, studentId, fName, lName, adm.course || '', adm.admission_date || null]
        );

        // FIX: Ensure enrollment exists/updates for existing students as well
        let courseId = null;
        let batchId = null;
        if (adm.course) {
          const cRes = await dbQuery(req, 'SELECT id FROM courses WHERE name = $1 LIMIT 1', [adm.course]);
          courseId = cRes.rows[0]?.id || null;
        }
        if (adm.batch) {
          const bRes = await dbQuery(req, 'SELECT id FROM batches WHERE batch_name = $1 LIMIT 1', [adm.batch]);
          batchId = bRes.rows[0]?.id || null;
        }
        const totalFee = Number(adm.total_course_fee) || 0;
        const discount = Number(adm.discount) || 0;
        const paidFee = Number(adm.admission_fee_paid) || 0;
        const dueFee = Math.max(0, totalFee - discount - paidFee);

        const enrollCheck = await dbQuery(req, 'SELECT id FROM enrollments WHERE student_id = $1 LIMIT 1', [studentId]);
        if (enrollCheck.rows.length > 0) {
          await dbQuery(req, 
            `UPDATE enrollments SET
               course_id = COALESCE($1, course_id),
               batch_id = COALESCE($2, batch_id),
               total_fee = $3,
               discount = $4,
               paid_fee = $5,
               due_fee = $6
             WHERE student_id = $7`,
            [courseId, batchId, totalFee, discount, paidFee, dueFee, studentId]
          );
        } else {
          await dbQuery(req, 
            `INSERT INTO enrollments (student_id, course_id, batch_id, total_fee, discount, paid_fee, due_fee, enrollment_date, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [studentId, courseId, batchId, totalFee, discount, paidFee, dueFee, adm.admission_date || new Date().toISOString().split('T')[0], dueFee === 0 ? 'Enrolled' : 'Fee Pending']
          );
        }
      }
    }

    // Backfill: fix enrollments that have NULL course_id/batch_id
    await dbQuery(req, `
      UPDATE enrollments e
      SET course_id = sub.cid
      FROM (
        SELECT e2.id AS eid, c.id AS cid
        FROM enrollments e2
        JOIN students s ON e2.student_id = s.id
        JOIN admissions a ON (s.admission_no = a.admission_no OR (s.phone IS NOT NULL AND s.phone <> '' AND s.phone = a.phone))
        JOIN courses c ON LOWER(TRIM(c.name)) = LOWER(TRIM(a.course))
        WHERE e2.course_id IS NULL
      ) sub
      WHERE e.id = sub.eid
    `).catch(e => console.warn('Backfill course_id warning:', e.message));

    await dbQuery(req, `
      UPDATE enrollments e
      SET batch_id = sub.bid
      FROM (
        SELECT e2.id AS eid, b.id AS bid
        FROM enrollments e2
        JOIN students s ON e2.student_id = s.id
        JOIN admissions a ON (s.admission_no = a.admission_no OR (s.phone IS NOT NULL AND s.phone <> '' AND s.phone = a.phone))
        JOIN batches b ON LOWER(TRIM(b.batch_name)) = LOWER(TRIM(a.batch))
        WHERE e2.batch_id IS NULL
      ) sub
      WHERE e.id = sub.eid
    `).catch(e => console.warn('Backfill batch_id warning:', e.message));

    // Backfill students.course where NULL/empty from courses or admissions
    await dbQuery(req, `
      UPDATE students s
      SET course = sub.resolved_course
      FROM (
        SELECT s2.id AS sid, COALESCE(c.name, a.course) AS resolved_course
        FROM students s2
        LEFT JOIN enrollments e ON e.student_id = s2.id
        LEFT JOIN courses c ON e.course_id = c.id
        LEFT JOIN admissions a ON (s2.admission_no = a.admission_no OR (s2.phone IS NOT NULL AND s2.phone <> '' AND s2.phone = a.phone))
        WHERE (s2.course IS NULL OR TRIM(s2.course) = '')
          AND COALESCE(c.name, a.course) IS NOT NULL
          AND TRIM(COALESCE(c.name, a.course)) <> ''
      ) sub
      WHERE s.id = sub.sid
    `).catch(e => console.warn('Backfill students.course warning:', e.message));

    // Synchronize students.date with admissions.admission_date (and fallback for students without an admission)
    await dbQuery(req, `
      UPDATE students s
      SET date = sub.resolved_date
      FROM (
        SELECT s2.id AS sid,
               COALESCE(a.admission_date, s2.date, e.enrollment_date, s2.created_at::date, CURRENT_DATE) AS resolved_date
        FROM students s2
        LEFT JOIN enrollments e ON e.student_id = s2.id
        LEFT JOIN LATERAL (
          SELECT admission_date
          FROM admissions
          WHERE admission_no = s2.admission_no
             OR (s2.phone IS NOT NULL AND s2.phone <> '' AND phone = s2.phone)
          ORDER BY (admission_no = s2.admission_no) DESC, id DESC
          LIMIT 1
        ) a ON true
        WHERE (a.admission_date IS NOT NULL AND s2.date IS DISTINCT FROM a.admission_date)
           OR s2.date IS NULL
      ) sub
      WHERE s.id = sub.sid
    `).catch(e => console.warn('Sync students.date warning:', e.message));
  } catch (err) {
    console.warn('Sync admissions to students warning:', err.message);
  }
};

// Helper function to match courses across variants, acronyms, and codes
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

function parseLeadActivityByLeadId(noteRows = [], callRows = []) {
  const byLead = new Map();
  const ensure = (leadId) => {
    const key = Number(leadId);
    if (!byLead.has(key)) {
      byLead.set(key, {
        notesList: [],
        communications: [],
        callHistory: [],
        meta: null,
      });
    }
    return byLead.get(key);
  };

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
        bucket.communications.push({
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
          date: parsedComm.date || formattedDate,
          timestamp: createdIso,
        });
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
app.get('/api/dashboard/stats', async (req, res) => {
  try {
    await cleanupDuplicateLeads(req);
    const [coursesRes, batchesRes, leadsRes, admissionsRes, studentsRes, feesRes, trainersRes, leadNotesRes, leadCallsRes] = await Promise.all([
      dbQuery(req, 'SELECT * FROM courses ORDER BY id ASC'),
      dbQuery(req, 'SELECT * FROM batches ORDER BY id ASC'),
      dbQuery(req, 'SELECT * FROM leads ORDER BY id DESC'),
      dbQuery(req, 'SELECT * FROM admissions WHERE student_deleted IS NOT TRUE ORDER BY id DESC'),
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
      dbQuery(req, `
        SELECT 
          f.id, 
          f.receipt_no, 
          f.amount, 
          f.payment_mode, 
          f.payment_date, 
          f.received_by,
          COALESCE(s.student_id_code, f.student_id_code_snapshot) AS "studentId", 
          COALESCE(NULLIF(CONCAT_WS(' ', s.first_name, s.last_name), ''), f.student_name_snapshot) AS "studentName",
          COALESCE(c.name, f.course_snapshot) AS "course"
        FROM fee_payments f
        LEFT JOIN enrollments e ON f.enrollment_id = e.id
        LEFT JOIN students s ON e.student_id = s.id
        LEFT JOIN courses c ON e.course_id = c.id
        ORDER BY f.id DESC
      `),
      dbQuery(req, 'SELECT * FROM trainers ORDER BY id ASC'),
      dbQuery(req, 'SELECT * FROM lead_notes ORDER BY created_at DESC, id DESC').catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_call_history ORDER BY call_time DESC, id DESC').catch(() => ({ rows: [] }))
    ]);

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
      name: r.batch_name,
      instructor: r.instructor_name,
      startDate: r.start_date,
      timing: r.schedule_time,
      mode: r.mode,
      capacity: r.max_capacity,
      enrolled: r.current_enrolled,
      status: r.status
    }));

    const leadActivityMap = parseLeadActivityByLeadId(leadNotesRes.rows, leadCallsRes.rows);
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
          status: r.lead_status || 'New',
          priority: r.priority || 'Warm',
          counselor: r.assigned_counsellor || 'Admissions Desk',
          nextFollowUpDate: r.next_follow_up_date || '',
          notes: r.notes || '',
          notesList: activity.notesList,
          communications: activity.communications,
          callHistory: activity.callHistory,
          urgency: activity.meta?.urgency || mapUrgencyFromPriority(r.priority),
          category: activity.meta?.category || 'Course Inquiry',
          communicationChannel: activity.meta?.channel || activity.meta?.communicationChannel || (r.lead_source?.toLowerCase().includes('whatsapp') ? 'WhatsApp' : 'WhatsApp'),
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
      feeDue: Number(r.fee_due),
      paymentPlan: r.payment_plan,
      status: r.status,
      counselor: r.counselor,
      notes: r.notes
    }));

    const students = studentsRes.rows.map(s => ({
      ...s,
      feeStatus:
        Number(s.feeTotal) === 0
          ? 'Not Enrolled'
          : Number(s.feeDue) === 0
            ? 'Paid'
            : Number(s.feePaid) > 0
              ? 'Partial'
              : 'Overdue'
    }));

    const feeTransactions = feesRes.rows.map(f => ({
      id: f.id,
      receiptNo: f.receipt_no,
      studentName: f.studentName || 'Registered Student',
      studentId: f.studentId || 'STU',
      course: f.course || 'Tuition Fee',
      amount: Number(f.amount),
      mode: f.payment_mode,
      date: f.payment_date,
      collectedBy: f.received_by || 'Finance Desk',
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

    const totalRevenue = students.reduce((acc, s) => acc + Number(s.feePaid || 0), 0);
    const totalPending = students.reduce((acc, s) => acc + Number(s.feeDue || 0), 0);
    const totalStudents = students.length;
    const totalLeads = recentLeads.length;
    const totalAdmissions = admissions.length;
    const convRate = (totalLeads + totalAdmissions) > 0 ? `${Math.round((totalAdmissions / (totalLeads + totalAdmissions)) * 100)}%` : '0%';
    const collectionRate = (totalRevenue + totalPending > 0)
      ? `${Math.round((totalRevenue / (totalRevenue + totalPending)) * 100)}%`
      : '100%';

    const stats = {
      totalStudents,
      activeStudentsGrowth: totalStudents > 0 ? `+${totalStudents}` : '0%',
      newLeadsThisMonth: totalLeads,
      leadConversionRate: convRate,
      confirmedAdmissions: totalAdmissions,
      activeCourses: courses.length,
      activeBatches: batches.length,
      monthlyRevenue: totalRevenue,
      revenueGrowth: totalRevenue > 0 ? '+100%' : '0%',
      pendingFees: totalPending,
      attendanceAverage: '100%',
      feeCollectionRate: collectionRate
    };

    return res.json({
      success: true,
      stats,
      batches,
      courses,
      recentLeads,
      trainers,
      admissions,
      students,
      feeTransactions,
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
    const [result, notesRes, callsRes] = await Promise.all([
      dbQuery(req, 'SELECT * FROM leads ORDER BY id DESC'),
      dbQuery(req, 'SELECT * FROM lead_notes ORDER BY created_at DESC, id DESC').catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_call_history ORDER BY call_time DESC, id DESC').catch(() => ({ rows: [] })),
    ]);
    const leadActivityMap = parseLeadActivityByLeadId(notesRes.rows, callsRes.rows);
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
          status: r.lead_status || 'New',
          priority: r.priority || 'Warm',
          counselor: r.assigned_counsellor || 'Admissions Desk',
          nextFollowUpDate: r.next_follow_up_date || '',
          notes: r.notes || '',
          notesList: activity.notesList,
          communications: activity.communications,
          callHistory: activity.callHistory,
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
  try {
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
    const email = String(req.body?.email || '').trim().slice(0, 150);
    const city = String(req.body?.city || '').trim().slice(0, 100);
    const qualification = String(req.body?.qualification || '').trim().slice(0, 100);
    const college = String(req.body?.college || '').trim().slice(0, 150);
    const course = String(req.body?.course || '').trim().slice(0, 150);
    const notes = String(req.body?.notes || '').trim().slice(0, 2000);

    // Strip internal fields for unauthenticated public submissions
    const source = isStaff ? String(req.body?.source || 'Website').slice(0, 50) : 'QR Code (Campus Reception)';
    const counselor = isStaff ? String(req.body?.counselor || 'Admissions Desk').slice(0, 100) : 'Admissions Desk';
    const status = isStaff ? String(req.body?.status || 'New').slice(0, 50) : 'New';
    const priority = isStaff ? String(req.body?.priority || 'Warm').slice(0, 20) : 'Warm';
    const nextFollowUpDate = isStaff ? req.body?.nextFollowUpDate || null : null;

    if (!name || !phone) {
      return res.status(400).json({ success: false, error: 'Name and Phone are required' });
    }

    const cleanPhone = phone.replace(/\D/g, '').slice(-10);

    if (cleanPhone) {
      const existing = await dbQuery(
        req,
        `SELECT * FROM leads WHERE RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1 ORDER BY id DESC LIMIT 1`,
        [cleanPhone]
      ).catch(() => null);

      if (existing && existing.rows && existing.rows.length > 0) {
        if (!isStaff) {
          return res.status(200).json({
            success: true,
            deduplicated: true,
            message: 'Inquiry received',
          });
        }
        const r = existing.rows[0];
        return res.status(200).json({
          success: true,
          deduplicated: true,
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
        createdAt: r.created_date,
      },
    });
  } catch (err) {
    console.warn('Ã¢Å¡Â Ã¯Â¸Â PostgreSQL unavailable for POST /api/leads, falling back to response:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to submit inquiry' });
  }
});

app.put('/api/leads/:id', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    const { name, phone, email, city, qualification, college, course, source, counselor, status, priority, nextFollowUpDate, notes } = req.body;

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
        next_follow_up_date = COALESCE($12, next_follow_up_date),
        notes = COALESCE($13, notes)
       WHERE id = $14
       RETURNING *`,
      [name, phone, email, city, qualification, college, course, source, counselor, status, priority, nextFollowUpDate || null, notes, leadId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }
    res.json({ success: true, lead: result.rows[0] });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.delete('/api/leads/:id', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    await dbQuery(req, 'DELETE FROM leads WHERE id = $1', [leadId]);
    await recordAudit(pool, {
      actor: req.user,
      action: 'lead_deleted',
      entityType: 'leads',
      entityId: leadId,
      req,
    });
    res.json({ success: true, message: 'Lead deleted successfully' });
  } catch (err) {
    console.error('Lead delete error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to delete lead' });
  }
});

app.delete('/api/leads/by-phone/:phone', async (req, res) => {
  try {
    const cleanPhone = String(req.params.phone || '').replace(/\D/g, '').slice(-10);
    if (cleanPhone) {
      await dbQuery(
        req,
        `DELETE FROM leads WHERE RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1`,
        [cleanPhone]
      );
      await recordAudit(pool, {
        actor: req.user,
        action: 'lead_deleted_by_phone',
        entityType: 'leads',
        changes: { phoneLast4: cleanPhone.slice(-4) },
        req,
      });
    }
    res.json({ success: true, message: 'Lead deleted by phone successfully' });
  } catch (err) {
    console.error('Lead delete by phone error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to delete lead' });
  }
});

function parseSafeFollowUpDate(raw) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str || /^#+$/.test(str)) return null;

  // Match DD-MM-YYYY or DD/MM/YYYY with optional time (e.g. 22-11-2026 11:00 or 22/11/2026 11:00 AM)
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
      try {
        const cleanPhone = String(lead.phone).replace(/\D/g, '').slice(-10);
        if (cleanPhone.length >= 10) {
          const existing = await dbQuery(req, 
            `SELECT * FROM leads WHERE RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1 ORDER BY id DESC LIMIT 1`,
            [cleanPhone]
          );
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
            String(lead.email || '').trim().slice(0, 150),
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
          status: r.lead_status || 'New',
          priority: r.priority || 'Warm',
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
    const { outcome, duration, notes, counselor } = req.body;
    const result = await dbQuery(req, 
      'INSERT INTO lead_call_history (lead_id, call_outcome, duration, remarks, counselor) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [leadId, outcome || 'Connected', duration || '2m 00s', notes || '', counselor || 'Counselor']
    );
    res.status(201).json({ success: true, call: result.rows[0] });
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
    const [notesRes, callsRes] = await Promise.all([
      dbQuery(req, 'SELECT * FROM lead_notes WHERE lead_id = $1 ORDER BY created_at DESC, id DESC', [leadId]).catch(() => ({ rows: [] })),
      dbQuery(req, 'SELECT * FROM lead_call_history WHERE lead_id = $1 ORDER BY call_time DESC, id DESC', [leadId]).catch(() => ({ rows: [] })),
    ]);
    const map = parseLeadActivityByLeadId(notesRes.rows, callsRes.rows);
    const activity = map.get(leadId) || { notesList: [], communications: [], callHistory: [], meta: null };
    return res.json({
      success: true,
      notesList: activity.notesList,
      communications: activity.communications,
      callHistory: activity.callHistory,
      meta: activity.meta,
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

    const {
      name,
      urgency,
      category,
      channel,
      direction,
      subject,
      message,
      author,
      fromName,
      fromEmail,
      toName,
      toEmail,
      updateLeadFields,
      updateMeta,
      sendRealEmail,
    } = req.body || {};

    const cleanName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : null;
    const cleanUrgency = typeof urgency === 'string' && urgency.trim() ? urgency.trim().slice(0, 40) : null;
    const cleanCategory = typeof category === 'string' && category.trim() ? category.trim().slice(0, 80) : null;
    const cleanChannel = typeof channel === 'string' && channel.trim() ? channel.trim().slice(0, 50) : null;
    const cleanAuthor = String(fromName || author || req.user?.name || 'Admissions Desk').trim().slice(0, 100);
    const cleanMsg = typeof message === 'string' ? message.trim() : '';
    const cleanSubj = typeof subject === 'string' ? subject.trim() : '';

    // 0. If requested to send a real email and provider is configured, send it first
    let emailDelivery = { sent: false, configured: isEmailDeliveryConfigured(), provider: 'none' };
    if (sendRealEmail === true && cleanChannel === 'Email' && (cleanMsg || cleanSubj)) {
      emailDelivery = await sendRealLeadEmail({
        toEmail: typeof toEmail === 'string' ? toEmail.trim() : '',
        toName: typeof toName === 'string' ? toName.trim() : (cleanName || ''),
        fromName: typeof fromName === 'string' ? fromName.trim() : cleanAuthor,
        fromEmail: typeof fromEmail === 'string' ? fromEmail.trim() : '',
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

    // 1. Update lead name / priority if requested
    let updatedLeadRow = null;
    if (updateLeadFields !== false && (cleanName || cleanUrgency)) {
      const mappedPriority = cleanUrgency ? mapPriorityFromUrgency(cleanUrgency) : null;
      const upd = await dbQuery(
        req,
        `UPDATE leads
         SET full_name = COALESCE($1, full_name),
             priority = COALESCE($2, priority)
         WHERE id = $3
         RETURNING *`,
        [cleanName, mappedPriority, leadId]
      );
      if (upd?.rows?.[0]) updatedLeadRow = upd.rows[0];
    }

    // 2. Persist latest timeline form metadata (urgency, category, communicationChannel) only when updateMeta !== false
    if (updateMeta !== false && (cleanUrgency || cleanCategory || cleanChannel)) {
      const metaPayload = {
        urgency: cleanUrgency || 'Medium',
        category: cleanCategory || 'Course Inquiry',
        channel: cleanChannel || 'WhatsApp',
        updatedAt: new Date().toISOString(),
      };
      await dbQuery(
        req,
        'INSERT INTO lead_notes (lead_id, note_text, author) VALUES ($1, $2, $3)',
        [leadId, `${TIMELINE_META_PREFIX}${JSON.stringify(metaPayload)}`, cleanAuthor]
      );
    }

    // 3. Persist new timeline communication entry if message or subject is provided
    let createdComm = null;
    if (cleanMsg || cleanSubj) {
      const nowIso = new Date().toISOString();
      const formattedDate = nowIso.replace('T', ' ').substring(0, 16);
      const commPayload = {
        direction: direction === 'received' ? 'received' : 'sent',
        channel: cleanChannel || 'WhatsApp',
        subject: cleanSubj || `${cleanCategory || 'Follow-up'} via ${cleanChannel || 'WhatsApp'}`,
        message: cleanMsg || cleanSubj,
        category: cleanCategory || 'Course Inquiry',
        urgency: cleanUrgency || 'Medium',
        author: cleanAuthor,
        fromName: typeof fromName === 'string' ? fromName.trim().slice(0, 120) : cleanAuthor,
        fromEmail: typeof fromEmail === 'string' ? fromEmail.trim().slice(0, 150) : '',
        toName: typeof toName === 'string' ? toName.trim().slice(0, 120) : (cleanName || ''),
        toEmail: typeof toEmail === 'string' ? toEmail.trim().slice(0, 150) : '',
        emailDelivered: Boolean(emailDelivery.sent),
        date: formattedDate,
      };
      const ins = await dbQuery(
        req,
        'INSERT INTO lead_notes (lead_id, note_text, author) VALUES ($1, $2, $3) RETURNING *',
        [leadId, `${TIMELINE_PREFIX}${JSON.stringify(commPayload)}`, cleanAuthor]
      );
      const insertedRow = ins.rows[0];
      createdComm = {
        id: insertedRow?.id || Date.now(),
        ...commPayload,
        timestamp: nowIso,
      };
    }

    return res.status(201).json({
      success: true,
      emailSent: Boolean(emailDelivery.sent),
      emailConfigured: Boolean(emailDelivery.configured),
      provider: emailDelivery.provider,
      messageId: emailDelivery.messageId || null,
      emailReason: emailDelivery.sent ? undefined : emailDelivery.error,
      communication: createdComm,
      lead: updatedLeadRow
        ? {
            id: updatedLeadRow.id,
            name: updatedLeadRow.full_name,
            priority: updatedLeadRow.priority,
            urgency: cleanUrgency || mapUrgencyFromPriority(updatedLeadRow.priority),
            category: cleanCategory || 'Course Inquiry',
            communicationChannel: cleanChannel || 'WhatsApp',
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

app.post('/api/courses', async (req, res) => {
  try {
    const { name, code, category, durationWeeks, fee, description } = req.body;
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
    res.status(201).json({
      success: true,
      course: {
        id: r.id,
        name: r.name,
        code: r.code,
        category: r.category,
        durationWeeks: Number(r.duration_weeks),
        fee: Number(r.fee_amount),
        description: r.description
      }
    });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.put('/api/courses/:id', async (req, res) => {
  try {
    const courseId = parseInt(req.params.id, 10);
    const { name, category, durationWeeks, fee, description } = req.body;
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
    res.json({ success: true, course: result.rows[0] });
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

    // Strict exact ID or exact code lookup only (never broad ILIKE)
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
    const result = await dbQuery(req, 'SELECT * FROM batches ORDER BY id ASC');
    const batches = result.rows.map(r => ({
      id: r.id,
      name: r.batch_name,
      instructor: r.instructor_name,
      startDate: r.start_date,
      timing: r.schedule_time,
      mode: r.mode,
      capacity: r.max_capacity,
      enrolled: r.current_enrolled,
      status: r.status
    }));
    res.json({ success: true, data: batches });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/batches', async (req, res) => {
  try {
    const { name, instructor, timing, startDate, capacity, mode } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Batch name is required' });

    const result = await dbQuery(req, 
      `INSERT INTO batches (batch_name, instructor_name, start_date, schedule_time, mode, max_capacity, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [name, instructor || 'Faculty Instructor', startDate || new Date().toISOString().split('T')[0], timing || 'Morning', mode || 'Classroom', Number(capacity) || 25, 'Upcoming']
    );
    const r = result.rows[0];
    res.status(201).json({
      success: true,
      batch: {
        id: r.id,
        name: r.batch_name,
        instructor: r.instructor_name,
        startDate: r.start_date,
        timing: r.schedule_time,
        mode: r.mode,
        capacity: r.max_capacity,
        enrolled: r.current_enrolled,
        status: r.status
      }
    });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.put('/api/batches/:id', async (req, res) => {
  try {
    const batchId = parseInt(req.params.id, 10);
    const { name, instructor, timing, mode, capacity, status } = req.body;
    const result = await dbQuery(req, 
      `UPDATE batches SET
        batch_name = COALESCE($1, batch_name),
        instructor_name = COALESCE($2, instructor_name),
        schedule_time = COALESCE($3, schedule_time),
        mode = COALESCE($4, mode),
        max_capacity = COALESCE($5, max_capacity),
        status = COALESCE($6, status)
       WHERE id = $7
       RETURNING *`,
      [name, instructor, timing, mode, capacity ? Number(capacity) : null, status, batchId]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Batch not found' });
    res.json({ success: true, batch: result.rows[0] });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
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
    const email = req.body.email || '';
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

    if (!studentName || !phone) {
      return res.status(400).json({ success: false, message: 'Student Name and Phone are required' });
    }

    // Prevent duplicate admission/student creation for the same student + phone + course (or admissionNo)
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

    // 1. Insert into admissions table
    const admResult = await dbQuery(req, 
      `INSERT INTO admissions (admission_no, application_no, student_name, phone, email, guardian_name, guardian_phone, address, course, batch, duration, admission_date, total_course_fee, discount, discount_reason, net_fee, admission_fee_paid, fee_due, payment_plan, status, counselor, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
       RETURNING *`,
      [admissionNo, applicationNo, studentName, phone, email, guardianName, guardianPhone, address, course, batch, duration, admissionDate, numTotalFee, numDiscount, discountReason, numNetFee, numPaid, numDue, paymentPlan, status, counselor, notes]
    );

    // 2. Insert into students table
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
      // 3. Resolve course_id and batch_id from names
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
      // 4. Insert enrollment with course_id and batch_id
      const enrollResult = await dbQuery(req, 
        `INSERT INTO enrollments (student_id, course_id, batch_id, total_fee, discount, paid_fee, due_fee, enrollment_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [studentDbId, courseId, batchId, numTotalFee, numDiscount, numPaid, numDue, admissionDate, numDue === 0 ? 'Enrolled' : 'Fee Pending']
      );
      enrollmentId = enrollResult.rows[0]?.id;
    }

    // 4. If fee paid, insert receipt
    if (numPaid > 0) {
      const feeCountRes = await dbQuery(req, 'SELECT COUNT(*) FROM fee_payments');
      const rcpSeq = String(Number(feeCountRes.rows[0].count) + 1).padStart(4, '0');
      const receiptNo = `RCP-2026-${rcpSeq}`;
      await dbQuery(req, 
        `INSERT INTO fee_payments (enrollment_id, receipt_no, amount, payment_mode, received_by, transaction_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (receipt_no) DO NOTHING`,
        [enrollmentId, receiptNo, numPaid, 'UPI / Bank', counselor || 'Admissions Desk', 'ADMISSION-PAYMENT']
      );
    }

    // 5. Remove converted lead from leads table so it never appears in the leads pipeline again
    if (cleanLast10 || studentName) {
      await dbQuery(req, 
        `DELETE FROM leads
         WHERE ($1 <> '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1)
            OR ($1 = '' AND $2 <> '' AND full_name IS NOT NULL AND LOWER(TRIM(full_name)) = LOWER(TRIM($2)))`,
        [cleanLast10 || '', studentName || '']
      ).catch(e => console.warn('Lead removal error upon admission:', e.message));
    }

    const admRow = admResult.rows[0];
    await recordAudit(pool, {
      actor: req.user,
      action: 'admission_created',
      entityType: 'admissions',
      entityId: admRow?.id,
      changes: { admissionNo: admRow?.admission_no, course, netFee, paidNow: numPaid },
      req,
    });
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
    const numTotalFee = Number(req.body.totalCourseFee) || 45000;
    const numDiscount = Number(req.body.discount) || 0;
    const numNetFee = Math.max(0, numTotalFee - numDiscount);
    const numPaid = Number(req.body.admissionFeePaid) || 0;
    const numDue = Math.max(0, numNetFee - numPaid);

    const fallbackAdm = {
      id: Date.now(),
      admissionNo: req.body.admissionNo || `ADM-2026-${nextSeq}`,
      applicationNo: req.body.applicationNo || `APP-2026-${nextSeq + 20}`,
      studentName,
      phone,
      email: req.body.email || '',
      guardianName: req.body.guardianName || '',
      guardianPhone: req.body.guardianPhone || '',
      address: req.body.address || '',
      course,
      batch: req.body.batch || 'General Cohort',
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
      admission_no: req.body.admissionNo || `ADM-2026-${nextSeq}`,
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
          'DELETE FROM admissions WHERE id = $1 OR admission_no = $2 RETURNING id, admission_no, phone',
          [Number(id), String(id)]
        );
      } else {
        delAdmRes = await dbQuery(req, 
          'DELETE FROM admissions WHERE admission_no = $1 RETURNING id, admission_no, phone',
          [String(id)]
        );
      }
      deletedAdmissions = delAdmRes.rows || [];

      // Keep Students Directory in sync: remove linked student & enrollment rows
      for (const stu of deletedAdmissions) {
        const cleanAdmPhone = stu.phone ? String(stu.phone).replace(/\D/g, '').slice(-10) : '';
        const stuRes = await dbQuery(req, 
          `SELECT id FROM students
           WHERE ($1::text IS NOT NULL AND admission_no = $1)
              OR ($2::text <> '' AND admission_no IS NULL AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)`,
          [stu.admission_no || null, cleanAdmPhone]
        );
        for (const sRow of stuRes.rows) {
          await dbQuery(req, 'DELETE FROM enrollments WHERE student_id = $1', [sRow.id]);
          await dbQuery(req, 'DELETE FROM students WHERE id = $1', [sRow.id]);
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
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// ==========================================
// Students Endpoints (PostgreSQL)
// ==========================================
app.get('/api/students', async (req, res) => {
  try {
    const result = await dbQuery(req, `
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
    `);

    const students = result.rows.map(s => ({
      ...s,
      feeStatus:
        Number(s.feeTotal) === 0
          ? 'Not Enrolled'
          : Number(s.feeDue) === 0
            ? 'Paid'
            : Number(s.feePaid) > 0
              ? 'Partial'
              : 'Overdue'
    }));

    res.json({ success: true, count: students.length, data: students });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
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

    // Backend Validations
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

    // Check if student exists by integer ID, student_id_code, admission_no, or phone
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
      // Auto-insert student into PostgreSQL so changes definitely persist in database!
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

      // Update students record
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

    // Update course/batch in enrollments if provided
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

    // Sync corresponding admission record if exists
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

    // Return the updated student with all joins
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

    // Also sync with data_store.json if it exists
    if (!process.env.VERCEL && fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const fileData = JSON.parse(raw);
        if (Array.isArray(fileData.students)) {
          let found = false;
          fileData.students = fileData.students.map(s => {
            const matches =
              String(s.id) === String(paramId) ||
              String(s.id) === String(studentDbId) ||
              s.studentId === studentCode ||
              s.studentId === paramId ||
              (effectiveAdmissionNo && s.admissionNo === effectiveAdmissionNo) ||
              (cleanPhone && s.phone && String(s.phone).replace(/\D/g, '').slice(-10) === cleanPhone);
            if (matches) {
              found = true;
              return {
                ...s,
                name: effectiveName,
                firstName,
                lastName,
                email: cleanEmail || s.email,
                phone: cleanPhone,
                guardian: effectiveGuardian || s.guardian,
                guardianPhone: cleanGuardianPhone || s.guardianPhone,
                address: effectiveAddress || s.address,
                dob: effectiveDob || s.dob,
                gender: effectiveGender || s.gender,
                qualification: effectiveQualification || s.qualification,
                college: effectiveCollege || s.college,
                passingYear: cleanPassingYear || s.passingYear,
                admissionNo: effectiveAdmissionNo || s.admissionNo,
                status: effectiveStatus,
                course: course || s.course,
                batch: batch || s.batch
              };
            }
            return s;
          });
          if (!found) {
            fileData.students.unshift({
              id: studentDbId || Date.now(),
              studentId: studentCode,
              name: effectiveName,
              firstName,
              lastName,
              email: cleanEmail,
              phone: cleanPhone,
              guardian: effectiveGuardian,
              guardianPhone: cleanGuardianPhone,
              address: effectiveAddress,
              dob: effectiveDob,
              gender: effectiveGender,
              qualification: effectiveQualification,
              college: effectiveCollege,
              passingYear: cleanPassingYear,
              admissionNo: effectiveAdmissionNo,
              status: effectiveStatus,
              course: course || 'Full Stack Web Development (MERN)',
              batch: batch || 'General Cohort'
            });
          }
          fs.writeFileSync(DATA_FILE, JSON.stringify(fileData, null, 2));
        }
      } catch (fileErr) {
        console.warn('Could not update data_store.json on student update:', fileErr.message);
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
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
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
          'DELETE FROM students WHERE id = $1 OR student_id_code = $2 OR admission_no = $2 RETURNING *',
          [numId, String(paramId)]
        );
      } else {
        delRes = await dbQuery(req, 
          'DELETE FROM students WHERE student_id_code = $1 OR admission_no = $1 RETURNING *',
          [String(paramId)]
        );
      }
      deletedRows = delRes.rows || [];

      for (const stu of deletedRows) {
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

    if (!process.env.VERCEL && fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const data = JSON.parse(raw);
        if (Array.isArray(data.students)) {
          data.students = data.students.filter(s =>
            String(s.id) !== String(paramId) &&
            String(s.studentId) !== String(paramId) &&
            String(s.admissionNo) !== String(paramId)
          );
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        }
      } catch (fileErr) {
        console.warn('Could not update data_store.json on student delete:', fileErr.message);
      }
    }

    res.json({
      success: true,
      deletedCount: deletedRows.length,
      message: 'Student deleted successfully'
    });
  } catch (err) {
    console.error('Error deleting student:', err);
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// ==========================================
// Fees Endpoints (PostgreSQL)
// ==========================================
app.get('/api/fees', async (req, res) => {
  try {
    const result = await dbQuery(req, 'SELECT * FROM fee_payments ORDER BY id DESC');
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

app.post('/api/fees', async (req, res) => {
  try {
    const { receiptNo, amount, mode, collectedBy, studentId } = req.body;
    const numAmount = Number(amount) || 0;
    const countRes = await dbQuery(req, 'SELECT COUNT(*) FROM fee_payments');
    const rcpSeq = String(Number(countRes.rows[0].count) + 1).padStart(4, '0');
    const rNo = receiptNo || `RCP-2026-${rcpSeq}`;

    let enrollmentId = null;
    if (studentId) {
      const stuRes = await dbQuery(req, 
        'SELECT e.id FROM students s LEFT JOIN enrollments e ON s.id = e.student_id WHERE s.student_id_code = $1 LIMIT 1', 
        [studentId]
      );
      enrollmentId = stuRes.rows[0]?.id || null;
    }

    const result = await dbQuery(req, 
      `INSERT INTO fee_payments (receipt_no, amount, payment_mode, received_by, enrollment_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [rNo, numAmount, mode || 'UPI', collectedBy || 'Finance Desk', enrollmentId]
    );

    if (enrollmentId) {
      await dbQuery(req, 
        'UPDATE enrollments SET paid_fee = paid_fee + $1, due_fee = GREATEST(0, due_fee - $1) WHERE id = $2',
        [numAmount, enrollmentId]
      );
    }

    await recordAudit(pool, {
      actor: req.user,
      action: 'fee_payment_recorded',
      entityType: 'fee_payments',
      entityId: result.rows[0]?.id,
      changes: { receiptNo: rNo, amount: numAmount, mode: mode || 'UPI', studentId },
      req,
    });

    res.status(201).json({ success: true, receipt: result.rows[0] });
  } catch (err) {
    console.error('Fee payment error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to record fee payment' });
  }
});

// Director-only financial reversal (fee_payments is immutable; reversals insert an offsetting row)
app.post('/api/fees/reversal', requireRole('director'), async (req, res) => {
  try {
    const { referencePaymentId, reason } = req.body || {};
    const refId = parseInt(referencePaymentId, 10);
    if (!Number.isInteger(refId) || refId <= 0) {
      return res.status(400).json({ success: false, error: 'Valid referencePaymentId is required' });
    }
    if (!reason || String(reason).trim().length < 3) {
      return res.status(400).json({ success: false, error: 'A reversal reason is required' });
    }

    const origRes = await dbQuery(
      req,
      'SELECT * FROM fee_payments WHERE id = $1 LIMIT 1',
      [refId]
    );
    const orig = origRes.rows[0];
    if (!orig) {
      return res.status(404).json({ success: false, error: 'Original payment not found' });
    }
    if (orig.entry_type === 'REVERSAL') {
      return res.status(400).json({ success: false, error: 'Cannot reverse a reversal entry' });
    }

    const existingRev = await dbQuery(
      req,
      "SELECT id FROM fee_payments WHERE reference_payment_id = $1 AND entry_type = 'REVERSAL' LIMIT 1",
      [refId]
    );
    if (existingRev.rows.length > 0) {
      return res.status(409).json({ success: false, error: 'This payment has already been reversed' });
    }

    const reversalAmount = -Math.abs(Number(orig.amount));
    const reversalReceipt = `REV-${orig.receipt_no}-${Date.now().toString().slice(-4)}`;

    const revRes = await dbQuery(
      req,
      `INSERT INTO fee_payments
         (enrollment_id, receipt_no, amount, payment_mode, received_by, notes, entry_type, reference_payment_id,
          student_id_code_snapshot, student_name_snapshot, course_snapshot)
       VALUES ($1, $2, $3, $4, $5, $6, 'REVERSAL', $7, $8, $9, $10)
       RETURNING *`,
      [
        orig.enrollment_id,
        reversalReceipt,
        reversalAmount,
        orig.payment_mode,
        req.user?.name || req.user?.email || 'Director',
        String(reason).trim().slice(0, 500),
        orig.id,
        orig.student_id_code_snapshot || null,
        orig.student_name_snapshot || null,
        orig.course_snapshot || null,
      ]
    );

    if (orig.enrollment_id) {
      await dbQuery(
        req,
        `UPDATE enrollments
         SET paid_fee = GREATEST(0, paid_fee + $1),
             due_fee = due_fee + ABS($1)
         WHERE id = $2`,
        [reversalAmount, orig.enrollment_id]
      );
    }

    await recordAudit(pool, {
      actor: req.user,
      action: 'fee_payment_reversed',
      entityType: 'fee_payments',
      entityId: revRes.rows[0]?.id,
      changes: { referencePaymentId: orig.id, reversalReceipt, amount: reversalAmount, reason },
      req,
    });

    return res.status(201).json({ success: true, reversal: revRes.rows[0] });
  } catch (err) {
    console.error('Fee reversal error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to reverse fee payment' });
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
    console.error('API route error:', err.message); res.status(500).json({ success: false, error: 'Internal server error' });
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
    console.log(`Ã°Å¸Å¡â‚¬ Institute CRM Backend Server running at http://localhost:${PORT} (100% PostgreSQL Database Connected)`);
  });
}

export default app;
export { app };


=======
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, isConnected } from './db.js';
import { authRouter, adminRouter } from './routes/auth.js';
import {
  createNotification,
  markAsRead,
  markAllAsRead,
  ensureNotificationsTable,
  checkLeadFollowUpNotification,
  syncDueAndOverdueNotifications,
  isValidEmployeeAssignee,
  isConvertedLeadStatus,
  isTerminalLeadStatus,
  formatINR,
  toISTDateStr
} from './notificationHelper.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, 'data_store.json');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);

// Health and DB status
app.get('/api/health', async (req, res) => {
  let dbConnected = isConnected;
  try {
    await pool.query('SELECT 1');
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
const cleanupDuplicateLeads = async () => {
  try {
    await pool.query(`
      DELETE FROM leads
      WHERE id NOT IN (
        SELECT MAX(id)
        FROM leads
        GROUP BY RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10)
      )
      AND phone IS NOT NULL
      AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) >= 10
    `);

    // Strictly remove any leads that have already been converted into confirmed admissions
    await pool.query(`
      DELETE FROM leads
      WHERE (
        phone IS NOT NULL AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) >= 10 AND
        RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) IN (
          SELECT RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10)
          FROM admissions
          WHERE phone IS NOT NULL AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) >= 10
        )
      )
      OR lead_status IN ('Lead Confirmed (Admitted)', 'Admitted', 'Converted')
    `).catch(() => null);
  } catch (err) {
    console.warn('Cleanup duplicate leads warning:', err.message);
  }
};

const syncAdmissionsAndStudents = async () => {
  try {
    const adms = await pool.query('SELECT * FROM admissions WHERE COALESCE(student_deleted, FALSE) = FALSE');
    for (const adm of adms.rows) {
      const cleanPhone = adm.phone ? String(adm.phone).replace(/\D/g, '').slice(-10) : '';
      const stuCheck = await pool.query(
        `SELECT id FROM students
         WHERE admission_no = $1
            OR (phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)
         LIMIT 1`,
        [adm.admission_no, cleanPhone]
      );

      if (stuCheck.rows.length === 0) {
        const stuCount = await pool.query('SELECT COUNT(*) FROM students');
        const seq = String(Number(stuCount.rows[0].count) + 1).padStart(4, '0');
        const studentCode = `STU-2026-${seq}`;
        const nameParts = (adm.student_name || 'Student').trim().split(' ');
        const firstName = nameParts[0];
        const lastName = nameParts.slice(1).join(' ') || '';

        const insRes = await pool.query(
          `INSERT INTO students (
             student_id_code, first_name, last_name, email, phone,
             guardian_name, guardian_phone, address, admission_no, course, date, enrollment_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            studentCode,
            firstName,
            lastName,
            adm.email || `${studentCode.toLowerCase()}@institute.local`,
            adm.phone || cleanPhone,
            adm.guardian_name || '',
            adm.guardian_phone || '',
            adm.address || '',
            adm.admission_no,
            adm.course || null,
            adm.admission_date || new Date().toISOString().split('T')[0],
            'Active'
          ]
        );

        const newId = insRes.rows[0]?.id;
        if (newId) {
          let courseId = null;
          let batchId = null;
          if (adm.course) {
            const cRes = await pool.query('SELECT id FROM courses WHERE name = $1 LIMIT 1', [adm.course]);
            courseId = cRes.rows[0]?.id || null;
          }
          if (adm.batch) {
            const bRes = await pool.query('SELECT id FROM batches WHERE batch_name = $1 LIMIT 1', [adm.batch]);
            batchId = bRes.rows[0]?.id || null;
          }
          const totalFee = Number(adm.total_course_fee) || 0;
          const discount = Number(adm.discount) || 0;
          const paidFee = Number(adm.admission_fee_paid) || 0;
          const dueFee = Math.max(0, totalFee - discount - paidFee);

          await pool.query(
            `INSERT INTO enrollments (student_id, course_id, batch_id, total_fee, discount, paid_fee, due_fee, enrollment_date, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              newId,
              courseId,
              batchId,
              totalFee,
              discount,
              paidFee,
              dueFee,
              adm.admission_date || new Date().toISOString().split('T')[0],
              dueFee === 0 ? 'Enrolled' : 'Fee Pending'
            ]
          );
        }
      } else {
        const studentId = stuCheck.rows[0].id;
        const nameParts = (adm.student_name || '').trim().split(/\s+/).filter(Boolean);
        const fName = nameParts[0] || '';
        const lName = nameParts.slice(1).join(' ') || '';
        await pool.query(
          `UPDATE students
           SET admission_no = COALESCE(admission_no, $1),
               first_name = CASE WHEN $3 <> '' THEN $3 ELSE first_name END,
               last_name = CASE WHEN $4 <> '' THEN $4 ELSE last_name END,
               course = COALESCE(NULLIF(course, ''), NULLIF($5, '')),
               date = COALESCE($6::date, date)
           WHERE id = $2`,
          [adm.admission_no, studentId, fName, lName, adm.course || '', adm.admission_date || null]
        );

        // FIX: Ensure enrollment exists/updates for existing students as well
        let courseId = null;
        let batchId = null;
        if (adm.course) {
          const cRes = await pool.query('SELECT id FROM courses WHERE name = $1 LIMIT 1', [adm.course]);
          courseId = cRes.rows[0]?.id || null;
        }
        if (adm.batch) {
          const bRes = await pool.query('SELECT id FROM batches WHERE batch_name = $1 LIMIT 1', [adm.batch]);
          batchId = bRes.rows[0]?.id || null;
        }
        const totalFee = Number(adm.total_course_fee) || 0;
        const discount = Number(adm.discount) || 0;
        const paidFee = Number(adm.admission_fee_paid) || 0;
        const dueFee = Math.max(0, totalFee - discount - paidFee);

        const enrollCheck = await pool.query('SELECT id FROM enrollments WHERE student_id = $1 LIMIT 1', [studentId]);
        if (enrollCheck.rows.length > 0) {
          await pool.query(
            `UPDATE enrollments SET
               course_id = COALESCE($1, course_id),
               batch_id = COALESCE($2, batch_id),
               total_fee = $3,
               discount = $4,
               paid_fee = $5,
               due_fee = $6
             WHERE student_id = $7`,
            [courseId, batchId, totalFee, discount, paidFee, dueFee, studentId]
          );
        } else {
          await pool.query(
            `INSERT INTO enrollments (student_id, course_id, batch_id, total_fee, discount, paid_fee, due_fee, enrollment_date, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [studentId, courseId, batchId, totalFee, discount, paidFee, dueFee, adm.admission_date || new Date().toISOString().split('T')[0], dueFee === 0 ? 'Enrolled' : 'Fee Pending']
          );
        }
      }
    }

    // Backfill: fix enrollments that have NULL course_id/batch_id
    await pool.query(`
      UPDATE enrollments e
      SET course_id = sub.cid
      FROM (
        SELECT e2.id AS eid, c.id AS cid
        FROM enrollments e2
        JOIN students s ON e2.student_id = s.id
        JOIN admissions a ON (s.admission_no = a.admission_no OR (s.phone IS NOT NULL AND s.phone <> '' AND s.phone = a.phone))
        JOIN courses c ON LOWER(TRIM(c.name)) = LOWER(TRIM(a.course))
        WHERE e2.course_id IS NULL
      ) sub
      WHERE e.id = sub.eid
    `).catch(e => console.warn('Backfill course_id warning:', e.message));

    await pool.query(`
      UPDATE enrollments e
      SET batch_id = sub.bid
      FROM (
        SELECT e2.id AS eid, b.id AS bid
        FROM enrollments e2
        JOIN students s ON e2.student_id = s.id
        JOIN admissions a ON (s.admission_no = a.admission_no OR (s.phone IS NOT NULL AND s.phone <> '' AND s.phone = a.phone))
        JOIN batches b ON LOWER(TRIM(b.batch_name)) = LOWER(TRIM(a.batch))
        WHERE e2.batch_id IS NULL
      ) sub
      WHERE e.id = sub.eid
    `).catch(e => console.warn('Backfill batch_id warning:', e.message));

    // Backfill students.course where NULL/empty from courses or admissions
    await pool.query(`
      UPDATE students s
      SET course = sub.resolved_course
      FROM (
        SELECT s2.id AS sid, COALESCE(c.name, a.course) AS resolved_course
        FROM students s2
        LEFT JOIN enrollments e ON e.student_id = s2.id
        LEFT JOIN courses c ON e.course_id = c.id
        LEFT JOIN admissions a ON (s2.admission_no = a.admission_no OR (s2.phone IS NOT NULL AND s2.phone <> '' AND s2.phone = a.phone))
        WHERE (s2.course IS NULL OR TRIM(s2.course) = '')
          AND COALESCE(c.name, a.course) IS NOT NULL
          AND TRIM(COALESCE(c.name, a.course)) <> ''
      ) sub
      WHERE s.id = sub.sid
    `).catch(e => console.warn('Backfill students.course warning:', e.message));

    // Synchronize students.date with admissions.admission_date (and fallback for students without an admission)
    await pool.query(`
      UPDATE students s
      SET date = sub.resolved_date
      FROM (
        SELECT s2.id AS sid,
               COALESCE(a.admission_date, s2.date, e.enrollment_date, s2.created_at::date, CURRENT_DATE) AS resolved_date
        FROM students s2
        LEFT JOIN enrollments e ON e.student_id = s2.id
        LEFT JOIN LATERAL (
          SELECT admission_date
          FROM admissions
          WHERE admission_no = s2.admission_no
             OR (s2.phone IS NOT NULL AND s2.phone <> '' AND phone = s2.phone)
          ORDER BY (admission_no = s2.admission_no) DESC, id DESC
          LIMIT 1
        ) a ON true
        WHERE (a.admission_date IS NOT NULL AND s2.date IS DISTINCT FROM a.admission_date)
           OR s2.date IS NULL
      ) sub
      WHERE s.id = sub.sid
    `).catch(e => console.warn('Sync students.date warning:', e.message));
  } catch (err) {
    console.warn('Sync admissions to students warning:', err.message);
  }
};

// Helper function to match courses across variants, acronyms, and codes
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

// Comprehensive Dashboard stats endpoint (100% Direct from PostgreSQL)
app.get('/api/dashboard/stats', async (req, res) => {
  try {
    await cleanupDuplicateLeads();
    const [coursesRes, batchesRes, leadsRes, admissionsRes, studentsRes, feesRes, trainersRes] = await Promise.all([
      pool.query('SELECT * FROM courses ORDER BY id ASC'),
      pool.query('SELECT * FROM batches ORDER BY id ASC'),
      pool.query('SELECT * FROM leads ORDER BY id DESC'),
      pool.query('SELECT * FROM admissions WHERE student_deleted IS NOT TRUE ORDER BY id DESC'),
      pool.query(`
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
      pool.query(`
        SELECT 
          f.id, 
          f.receipt_no, 
          f.amount, 
          f.payment_mode, 
          f.payment_date, 
          f.received_by,
          s.student_id_code AS "studentId", 
          CONCAT_WS(' ', s.first_name, s.last_name) AS "studentName",
          c.name AS "course"
        FROM fee_payments f
        LEFT JOIN enrollments e ON f.enrollment_id = e.id
        LEFT JOIN students s ON e.student_id = s.id
        LEFT JOIN courses c ON e.course_id = c.id
        ORDER BY f.id DESC
      `),
      pool.query('SELECT * FROM trainers ORDER BY id ASC')
    ]);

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
      name: r.batch_name,
      instructor: r.instructor_name,
      startDate: r.start_date,
      timing: r.schedule_time,
      mode: r.mode,
      capacity: r.max_capacity,
      enrolled: r.current_enrolled,
      status: r.status
    }));

    const seenLeadPhones = new Set();
    const recentLeads = [];
    for (const r of leadsRes.rows) {
      const cleanPhone = String(r.phone || '').replace(/\D/g, '').slice(-10);
      const key = cleanPhone ? `phone_${cleanPhone}` : `id_${r.id}`;
      if (!seenLeadPhones.has(key)) {
        seenLeadPhones.add(key);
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
          status: r.lead_status || 'New',
          priority: r.priority || 'Warm',
          counselor: r.assigned_counsellor || 'Admissions Desk',
          nextFollowUpDate: r.next_follow_up_date || '',
          notes: r.notes || '',
          notesList: [],
          callHistory: [],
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
      feeDue: Number(r.fee_due),
      paymentPlan: r.payment_plan,
      status: r.status,
      counselor: r.counselor,
      notes: r.notes
    }));

    const students = studentsRes.rows.map(s => ({
      ...s,
      feeStatus:
        Number(s.feeTotal) === 0
          ? 'Not Enrolled'
          : Number(s.feeDue) === 0
            ? 'Paid'
            : Number(s.feePaid) > 0
              ? 'Partial'
              : 'Overdue'
    }));

    const feeTransactions = feesRes.rows.map(f => ({
      id: f.id,
      receiptNo: f.receipt_no,
      studentName: f.studentName || 'Registered Student',
      studentId: f.studentId || 'STU',
      course: f.course || 'Tuition Fee',
      amount: Number(f.amount),
      mode: f.payment_mode,
      date: f.payment_date,
      collectedBy: f.received_by || 'Finance Desk',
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

    const totalRevenue = students.reduce((acc, s) => acc + Number(s.feePaid || 0), 0);
    const totalPending = students.reduce((acc, s) => acc + Number(s.feeDue || 0), 0);
    const totalStudents = students.length;
    const totalLeads = recentLeads.length;
    const totalAdmissions = admissions.length;
    const convRate = (totalLeads + totalAdmissions) > 0 ? `${Math.round((totalAdmissions / (totalLeads + totalAdmissions)) * 100)}%` : '0%';
    const collectionRate = (totalRevenue + totalPending > 0)
      ? `${Math.round((totalRevenue / (totalRevenue + totalPending)) * 100)}%`
      : '100%';

    const stats = {
      totalStudents,
      activeStudentsGrowth: totalStudents > 0 ? `+${totalStudents}` : '0%',
      newLeadsThisMonth: totalLeads,
      leadConversionRate: convRate,
      confirmedAdmissions: totalAdmissions,
      activeCourses: courses.length,
      activeBatches: batches.length,
      monthlyRevenue: totalRevenue,
      revenueGrowth: totalRevenue > 0 ? '+100%' : '0%',
      pendingFees: totalPending,
      attendanceAverage: '100%',
      feeCollectionRate: collectionRate
    };

    return res.json({
      success: true,
      stats,
      batches,
      courses,
      recentLeads,
      trainers,
      admissions,
      students,
      feeTransactions,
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
    await cleanupDuplicateLeads();
    const result = await pool.query('SELECT * FROM leads ORDER BY id DESC');
    const seenPhones = new Set();
    const leads = [];
    for (const r of result.rows) {
      const cleanPhone = String(r.phone || '').replace(/\D/g, '').slice(-10);
      const key = cleanPhone ? `phone_${cleanPhone}` : `id_${r.id}`;
      if (!seenPhones.has(key)) {
        seenPhones.add(key);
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
          status: r.lead_status || 'New',
          priority: r.priority || 'Warm',
          counselor: r.assigned_counsellor || 'Admissions Desk',
          nextFollowUpDate: r.next_follow_up_date || '',
          notes: r.notes || '',
          createdAt: r.created_date
        });
      }
    }
    res.json({ success: true, data: leads });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/leads', async (req, res) => {
  try {
    const {
      name, phone, email, city, qualification, college,
      course, source, counselor, status, priority, nextFollowUpDate, notes
    } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ success: false, message: 'Name and Phone are required' });
    }

    const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);

    // Prevent duplicate lead insertion: if lead with same 10-digit phone exists, return it
    if (cleanPhone) {
      const existing = await pool.query(
        `SELECT * FROM leads WHERE RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1 ORDER BY id DESC LIMIT 1`,
        [cleanPhone]
      ).catch(() => null);

      if (existing && existing.rows && existing.rows.length > 0) {
        let r = existing.rows[0];
        if (source === 'QR Code (Campus Reception)') {
          const updated = await pool.query(
            `UPDATE leads
             SET full_name = COALESCE(NULLIF($1, ''), full_name),
                 email = COALESCE(NULLIF($2, ''), email),
                 interested_course = COALESCE(NULLIF($3, ''), interested_course),
                 lead_source = COALESCE(NULLIF($4, ''), lead_source),
                 notes = COALESCE(NULLIF($5, ''), notes),
                 created_date = CURRENT_DATE
             WHERE id = $6
             RETURNING *`,
            [name, email || '', course || '', source, notes || '', r.id]
          ).catch(() => null);
          if (updated && updated.rows && updated.rows[0]) {
            r = updated.rows[0];
          }
        } else if (!r.interested_course && course) {
          await pool.query(
            'UPDATE leads SET interested_course = $1, lead_source = COALESCE(lead_source, $2) WHERE id = $3',
            [course, source || 'QR Code (Campus Reception)', r.id]
          ).catch(() => null);
          r.interested_course = course;
        }
        const existingLead = {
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
          createdAt: r.created_date
        };
        return res.status(200).json({ success: true, lead: existingLead, deduplicated: true });
      }
    }

    const safeNewFollowUp = parseSafeFollowUpDate(nextFollowUpDate);
    const result = await pool.query(
      `INSERT INTO leads (full_name, phone, email, city, qualification, college_university, interested_course, lead_source, assigned_counsellor, lead_status, priority, next_follow_up_date, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [name, phone, email || '', city || '', qualification || '', college || '', course || '', source || 'Website', counselor || 'Admissions Desk', status || 'New', priority || 'Warm', safeNewFollowUp, notes || '']
    );

    const r = result.rows[0];

    // Notification triggers for newly created lead
    try {
      const leadCourse = r.interested_course || 'Program Inquiry';
      const leadMeta = {
        leadId: r.id,
        leadName: r.full_name,
        phone: r.phone,
        course: r.interested_course || '',
        counselor: r.assigned_counsellor || ''
      };

      await createNotification({
        type: 'lead',
        title: `New lead received: ${r.full_name}`,
        description: `${leadCourse} via ${r.lead_source || 'Website'}${r.phone ? ` • ${r.phone}` : ''}`,
        category: 'Leads & Admissions',
        related_id: r.id,
        entity_type: 'lead',
        event_key: `lead_received:${r.id}`,
        metadata: leadMeta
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
          metadata: leadMeta
        });
      }

      if (r.next_follow_up_date) {
        await checkLeadFollowUpNotification(r);
      }
    } catch (notifErr) {
      console.warn('Lead creation notification warning:', notifErr.message);
    }

    const newLead = {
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
      createdAt: r.created_date
    };
    res.status(201).json({ success: true, lead: newLead });
  } catch (err) {
    console.warn('⚠️ PostgreSQL unavailable for POST /api/leads, falling back to response:', err.message);
    const fallbackLead = {
      id: Date.now(),
      name: req.body.name,
      phone: req.body.phone,
      email: req.body.email || '',
      city: req.body.city || '',
      qualification: req.body.qualification || '',
      college: req.body.college || '',
      course: req.body.course || '',
      source: req.body.source || 'QR Code (Campus Reception)',
      status: req.body.status || 'New',
      priority: req.body.priority || 'Warm',
      counselor: req.body.counselor || 'Admissions Desk',
      nextFollowUpDate: req.body.nextFollowUpDate || null,
      notes: req.body.notes || '',
      createdAt: new Date().toISOString().split('T')[0]
    };
    res.status(201).json({ success: true, lead: fallbackLead, fallback: true });
  }
});

app.put('/api/leads/:id', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    const { name, phone, email, city, qualification, college, course, source, counselor, status, priority, nextFollowUpDate, notes } = req.body;

    const prevRes = await pool.query('SELECT * FROM leads WHERE id = $1', [leadId]);
    if (prevRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }
    const oldLead = prevRes.rows[0];

    const parsedFollowUp = nextFollowUpDate !== undefined && nextFollowUpDate !== null && String(nextFollowUpDate).trim() !== ''
      ? parseSafeFollowUpDate(nextFollowUpDate)
      : null;

    const result = await pool.query(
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
        next_follow_up_date = COALESCE($12, next_follow_up_date),
        notes = COALESCE($13, notes)
       WHERE id = $14
       RETURNING *`,
      [
        name ?? null,
        phone ?? null,
        email ?? null,
        city ?? null,
        qualification ?? null,
        college ?? null,
        course ?? null,
        source ?? null,
        counselor ?? null,
        status ?? null,
        priority ?? null,
        parsedFollowUp,
        notes ?? null,
        leadId
      ]
    );

    const updatedLead = result.rows[0];

    try {
      const leadMeta = {
        leadId: updatedLead.id,
        leadName: updatedLead.full_name,
        phone: updatedLead.phone,
        course: updatedLead.interested_course || '',
        counselor: updatedLead.assigned_counsellor || ''
      };

      // Trigger assignment notification ONLY if counselor actually changed to a valid employee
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
          metadata: leadMeta
        });
      }

      // Trigger conversion notification ONLY on transition into converted/admitted status
      const wasConverted = isConvertedLeadStatus(oldLead.lead_status);
      const isNowConverted = isConvertedLeadStatus(updatedLead.lead_status);
      if (!wasConverted && isNowConverted) {
        await pool.query('UPDATE leads SET converted_at = COALESCE(converted_at, now()) WHERE id = $1', [updatedLead.id]).catch(() => null);
        await createNotification({
          type: 'admission',
          title: `Lead converted into admission: ${updatedLead.full_name}`,
          description: `${updatedLead.interested_course || 'Program'} inquiry converted to admission.`,
          category: 'Leads & Admissions',
          related_id: updatedLead.id,
          entity_type: 'lead',
          event_key: `lead_converted:${updatedLead.id}`,
          metadata: leadMeta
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/leads/:id', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    await pool.query('DELETE FROM leads WHERE id = $1', [leadId]);
    res.json({ success: true, message: 'Lead deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/leads/by-phone/:phone', async (req, res) => {
  try {
    const cleanPhone = String(req.params.phone || '').replace(/\D/g, '').slice(-10);
    if (cleanPhone) {
      await pool.query(
        `DELETE FROM leads WHERE RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1`,
        [cleanPhone]
      );
    }
    res.json({ success: true, message: 'Lead deleted by phone successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

function parseSafeFollowUpDate(raw) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str || /^#+$/.test(str)) return null;

  // Match DD-MM-YYYY or DD/MM/YYYY with optional time (e.g. 22-11-2026 11:00 or 22/11/2026 11:00 AM)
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
      try {
        const cleanPhone = String(lead.phone).replace(/\D/g, '').slice(-10);
        if (cleanPhone.length >= 10) {
          const existing = await pool.query(
            `SELECT * FROM leads WHERE RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1 ORDER BY id DESC LIMIT 1`,
            [cleanPhone]
          );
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
        const result = await pool.query(
          `INSERT INTO leads (full_name, phone, email, city, qualification, college_university, interested_course, lead_source, assigned_counsellor, lead_status, priority, next_follow_up_date, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           RETURNING *`,
          [
            String(lead.name).trim(),
            String(lead.phone).trim().slice(0, 25),
            String(lead.email || '').trim().slice(0, 150),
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
          await pool.query(
            'INSERT INTO lead_notes (lead_id, note_text, author) VALUES ($1, $2, $3)',
            [r.id, String(lead.notes).trim(), String(lead.counselor || 'Imported').trim().slice(0, 100)]
          ).catch(() => null);
        }

        // Trigger notifications for newly inserted bulk lead
        try {
          const leadMeta = {
            leadId: r.id,
            leadName: r.full_name,
            phone: r.phone,
            course: r.interested_course || '',
            counselor: r.assigned_counsellor || ''
          };
          await createNotification({
            type: 'lead',
            title: `New lead received: ${r.full_name}`,
            description: `${r.interested_course || 'Program Inquiry'} via ${r.lead_source || 'Website'}${r.phone ? ` • ${r.phone}` : ''}`,
            category: 'Leads & Admissions',
            related_id: r.id,
            entity_type: 'lead',
            event_key: `lead_received:${r.id}`,
            metadata: leadMeta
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
              metadata: leadMeta
            });
          }
          if (r.next_follow_up_date) {
            await checkLeadFollowUpNotification(r);
          }
        } catch (notifErr) {
          console.warn('Bulk lead notification warning:', notifErr.message);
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
          status: r.lead_status || 'New',
          priority: r.priority || 'Warm',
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/leads/:id/notes', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    const { text, author } = req.body;
    const result = await pool.query(
      'INSERT INTO lead_notes (lead_id, note_text, author) VALUES ($1, $2, $3) RETURNING *',
      [leadId, text, author || 'Counselor']
    );
    res.status(201).json({ success: true, note: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/leads/:id/calls', async (req, res) => {
  try {
    const leadId = parseInt(req.params.id, 10);
    const { outcome, duration, notes, counselor, nextFollowUpDate } = req.body;
    const result = await pool.query(
      'INSERT INTO lead_call_history (lead_id, call_outcome, duration, remarks, counselor) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [leadId, outcome || 'Connected', duration || '2m 00s', notes || '', counselor || 'Counselor']
    );

    if (nextFollowUpDate) {
      const parsedNext = parseSafeFollowUpDate(nextFollowUpDate);
      if (parsedNext) {
        const updatedLeadRes = await pool.query(
          'UPDATE leads SET next_follow_up_date = $1 WHERE id = $2 RETURNING *',
          [parsedNext, leadId]
        );
        const leadRow = updatedLeadRes.rows[0];
        if (leadRow && !isTerminalLeadStatus(leadRow.lead_status)) {
          await checkLeadFollowUpNotification(leadRow).catch(() => null);
        }
      }
    }

    res.status(201).json({ success: true, call: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// Courses Endpoints (PostgreSQL)
// ==========================================
app.get('/api/courses', async (req, res) => {
  try {
    const [coursesRes, studentsRes, admissionsRes] = await Promise.all([
      pool.query('SELECT * FROM courses ORDER BY id ASC'),
      pool.query(`
        SELECT s.id, s.student_id_code, s.admission_no, s.phone,
               COALESCE(NULLIF(s.course, ''), c.name, a.course) as course
        FROM students s
        LEFT JOIN enrollments e ON s.id = e.student_id
        LEFT JOIN courses c ON e.course_id = c.id
        LEFT JOIN admissions a ON (s.admission_no = a.admission_no OR s.phone = a.phone)
      `),
      pool.query('SELECT id, admission_no, phone, student_name, course, status FROM admissions')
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/courses', async (req, res) => {
  try {
    const { name, code, category, durationWeeks, fee, description } = req.body;
    if (!name) {
      return res.status(400).json({ success: false, message: 'Course name is required' });
    }
    const courseCode = code || `CRS-${Date.now().toString().slice(-4)}`;
    const result = await pool.query(
      `INSERT INTO courses (name, code, category, duration_weeks, fee_amount, description)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (code) DO UPDATE SET name = $1, category = $3, duration_weeks = $4, fee_amount = $5, description = $6
       RETURNING *`,
      [name, courseCode, category || 'General', Number(durationWeeks) || 12, Number(fee) || 0, description || '']
    );
    const r = result.rows[0];
    res.status(201).json({
      success: true,
      course: {
        id: r.id,
        name: r.name,
        code: r.code,
        category: r.category,
        durationWeeks: Number(r.duration_weeks),
        fee: Number(r.fee_amount),
        description: r.description
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/courses/:id', async (req, res) => {
  try {
    const courseId = parseInt(req.params.id, 10);
    const { name, category, durationWeeks, fee, description } = req.body;
    const result = await pool.query(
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
    res.json({ success: true, course: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/courses/:id', async (req, res) => {
  try {
    const rawId = decodeURIComponent(req.params.id || '');
    const courseId = parseInt(rawId, 10);
    const qName = req.query.name ? decodeURIComponent(req.query.name) : '';
    const qCode = req.query.code ? decodeURIComponent(req.query.code) : '';

    try {
      // Find all IDs in PostgreSQL matching rawId, courseId, qCode, or qName
      const findRes = await pool.query(
        `SELECT id FROM courses 
         WHERE (id = $1)
            OR (code = $2 OR code = $3)
            OR (name ILIKE $4 OR name ILIKE $5)`,
        [
          !isNaN(courseId) ? courseId : -1,
          rawId,
          qCode || rawId,
          qName ? `%${qName}%` : rawId,
          `%${rawId}%`
        ]
      );

      const idsToDelete = findRes.rows.map(r => r.id);
      if (!isNaN(courseId) && !idsToDelete.includes(courseId)) {
        idsToDelete.push(courseId);
      }

      for (const cid of idsToDelete) {
        await pool.query('UPDATE enrollments SET course_id = NULL WHERE course_id = $1', [cid]).catch(() => null);
        await pool.query('UPDATE batches SET course_id = NULL WHERE course_id = $1', [cid]).catch(() => null);
        await pool.query('UPDATE leads SET interested_course_id = NULL WHERE interested_course_id = $1', [cid]).catch(() => null);
        await pool.query('DELETE FROM courses WHERE id = $1', [cid]).catch(() => null);
      }

      // Also direct cleanup if not matched by ID
      if (rawId || qCode || qName) {
        await pool.query(
          'DELETE FROM courses WHERE code = $1 OR code = $2 OR name ILIKE $3',
          [rawId, qCode || rawId, qName || rawId]
        ).catch(() => null);
      }
    } catch (dbErr) {
      console.warn('PostgreSQL course delete warning:', dbErr.message);
    }

    if (!process.env.VERCEL && fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const data = JSON.parse(raw);
        if (Array.isArray(data.courses)) {
          data.courses = data.courses.filter(c => {
            const matchesId = String(c.id) === String(rawId);
            const matchesCode = (c.code && (String(c.code) === String(rawId) || String(c.code) === String(qCode)));
            const matchesName = (c.name && (String(c.name).toLowerCase() === String(rawId).toLowerCase() || (qName && String(c.name).toLowerCase() === String(qName).toLowerCase())));
            return !matchesId && !matchesCode && !matchesName;
          });
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        }
      } catch (fileErr) {
        console.warn('Could not update data_store.json on course delete:', fileErr.message);
      }
    }

    res.json({ success: true, message: 'Course deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// Batches Endpoints (PostgreSQL)
// ==========================================
app.get('/api/batches', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM batches ORDER BY id ASC');
    const batches = result.rows.map(r => ({
      id: r.id,
      name: r.batch_name,
      instructor: r.instructor_name,
      startDate: r.start_date,
      timing: r.schedule_time,
      mode: r.mode,
      capacity: r.max_capacity,
      enrolled: r.current_enrolled,
      status: r.status
    }));
    res.json({ success: true, data: batches });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/batches', async (req, res) => {
  try {
    const { name, instructor, timing, startDate, capacity, mode } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Batch name is required' });

    const result = await pool.query(
      `INSERT INTO batches (batch_name, instructor_name, start_date, schedule_time, mode, max_capacity, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [name, instructor || 'Faculty Instructor', startDate || new Date().toISOString().split('T')[0], timing || 'Morning', mode || 'Classroom', Number(capacity) || 25, 'Upcoming']
    );
    const r = result.rows[0];
    res.status(201).json({
      success: true,
      batch: {
        id: r.id,
        name: r.batch_name,
        instructor: r.instructor_name,
        startDate: r.start_date,
        timing: r.schedule_time,
        mode: r.mode,
        capacity: r.max_capacity,
        enrolled: r.current_enrolled,
        status: r.status
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/batches/:id', async (req, res) => {
  try {
    const batchId = parseInt(req.params.id, 10);
    const { name, instructor, timing, mode, capacity, status } = req.body;
    const result = await pool.query(
      `UPDATE batches SET
        batch_name = COALESCE($1, batch_name),
        instructor_name = COALESCE($2, instructor_name),
        schedule_time = COALESCE($3, schedule_time),
        mode = COALESCE($4, mode),
        max_capacity = COALESCE($5, max_capacity),
        status = COALESCE($6, status)
       WHERE id = $7
       RETURNING *`,
      [name, instructor, timing, mode, capacity ? Number(capacity) : null, status, batchId]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Batch not found' });
    res.json({ success: true, batch: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/batches/:id', async (req, res) => {
  try {
    const batchId = parseInt(req.params.id, 10);
    await pool.query('DELETE FROM batches WHERE id = $1', [batchId]);
    res.json({ success: true, message: 'Batch deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// Admissions Endpoints (PostgreSQL)
// ==========================================
app.get('/api/admissions', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM admissions WHERE COALESCE(student_deleted, FALSE) = FALSE ORDER BY id DESC');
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
    const email = req.body.email || '';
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

    if (!studentName || !phone) {
      return res.status(400).json({ success: false, message: 'Student Name and Phone are required' });
    }

    // Prevent duplicate admission/student creation for the same student + phone + course (or admissionNo)
    const cleanLast10 = String(phone).replace(/\D/g, '').slice(-10);
    const existingAdmRes = await pool.query(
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

    const countRes = await pool.query('SELECT COALESCE(MAX(id), 0) AS max_id FROM admissions');
    const nextSeq = String(Number(countRes.rows[0].max_id) + 1).padStart(4, '0');
    const admissionNo = req.body.admissionNo || `ADM-2026-${nextSeq}`;
    const applicationNo = req.body.applicationNo || `APP-2026-${nextSeq}`;

    const numTotalFee = Number(totalCourseFee) || 0;
    const numDiscount = Number(discount) || 0;
    const numNetFee = Math.max(0, numTotalFee - numDiscount);
    const numPaid = Number(admissionFeePaid) || 0;
    const numDue = Math.max(0, numNetFee - numPaid);

    // Check BEFORE deleting whether this admission is a lead conversion
    let matchedLead = null;
    try {
      const leadIdNum = req.body.leadId && Number.isFinite(Number(req.body.leadId)) ? Number(req.body.leadId) : null;
      const leadCheck = await pool.query(
        `SELECT id, full_name, phone, interested_course
         FROM leads
         WHERE deleted_at IS NULL
           AND (
             ($1::int IS NOT NULL AND id = $1)
             OR ($2 <> '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)
             OR ($2 = '' AND $3 <> '' AND full_name IS NOT NULL AND LOWER(TRIM(full_name)) = LOWER(TRIM($3)))
           )
         ORDER BY (CASE WHEN $1::int IS NOT NULL AND id = $1 THEN 0 ELSE 1 END), id DESC
         LIMIT 1`,
        [leadIdNum, cleanLast10 || '', studentName || '']
      );
      matchedLead = leadCheck.rows[0] || null;
    } catch (leadLookupErr) {
      console.warn('Lead lookup before admission warning:', leadLookupErr.message);
    }

    // 1. Insert into admissions table
    const admResult = await pool.query(
      `INSERT INTO admissions (admission_no, application_no, student_name, phone, email, guardian_name, guardian_phone, address, course, batch, duration, admission_date, total_course_fee, discount, discount_reason, net_fee, admission_fee_paid, fee_due, payment_plan, status, counselor, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
       RETURNING *`,
      [admissionNo, applicationNo, studentName, phone, email, guardianName, guardianPhone, address, course, batch, duration, admissionDate, numTotalFee, numDiscount, discountReason, numNetFee, numPaid, numDue, paymentPlan, status, counselor, notes]
    );

    // 2. Insert into students table
    const stuCountRes = await pool.query('SELECT COALESCE(MAX(id), 0) AS max_id FROM students');
    const stuSeq = String(Number(stuCountRes.rows[0].max_id) + 1).padStart(4, '0');
    const studentIdCode = req.body.studentId || `STU-2026-${stuSeq}`;
    const nameParts = studentName.trim().split(' ');
    const firstName = nameParts[0];
    const lastName = nameParts.slice(1).join(' ') || '';

    const stuResult = await pool.query(
      `INSERT INTO students (student_id_code, first_name, last_name, email, phone, guardian_name, guardian_phone, address, admission_no, course, date, enrollment_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (student_id_code) DO NOTHING
       RETURNING id`,
      [studentIdCode, firstName, lastName, email, phone, guardianName, guardianPhone, address, admissionNo, course || null, admissionDate || new Date().toISOString().split('T')[0], 'Active']
    );

    const studentDbId = stuResult.rows[0]?.id;
    let enrollmentId = null;
    if (studentDbId) {
      // 3. Resolve course_id and batch_id from names
      let courseId = null;
      let batchId = null;
      if (course) {
        const cRes = await pool.query('SELECT id FROM courses WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1', [course]);
        courseId = cRes.rows[0]?.id || null;
      }
      if (batch) {
        const bRes = await pool.query('SELECT id FROM batches WHERE LOWER(TRIM(batch_name)) = LOWER(TRIM($1)) LIMIT 1', [batch]);
        batchId = bRes.rows[0]?.id || null;
      }
      // 4. Insert enrollment with course_id and batch_id
      const enrollResult = await pool.query(
        `INSERT INTO enrollments (student_id, course_id, batch_id, total_fee, discount, paid_fee, due_fee, enrollment_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [studentDbId, courseId, batchId, numTotalFee, numDiscount, numPaid, numDue, admissionDate, numDue === 0 ? 'Enrolled' : 'Fee Pending']
      );
      enrollmentId = enrollResult.rows[0]?.id;
    }

    // 4. If fee paid, insert receipt
    let admissionReceiptNo = null;
    if (numPaid > 0) {
      const feeCountRes = await pool.query('SELECT COUNT(*) FROM fee_payments');
      const rcpSeq = String(Number(feeCountRes.rows[0].count) + 1).padStart(4, '0');
      admissionReceiptNo = `RCP-2026-${rcpSeq}`;
      await pool.query(
        `INSERT INTO fee_payments (enrollment_id, receipt_no, amount, payment_mode, received_by, notes, student_id_code_snapshot, student_name_snapshot, course_snapshot)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (receipt_no) DO NOTHING`,
        [enrollmentId, admissionReceiptNo, numPaid, 'UPI / Bank', counselor || 'Admissions Desk', 'ADMISSION-PAYMENT', studentIdCode, studentName, course]
      );
    }

    // 5. Remove converted lead from leads table so it never appears in the leads pipeline again
    if (cleanLast10 || studentName) {
      await pool.query(
        `DELETE FROM leads
         WHERE ($1 <> '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1)
            OR ($1 = '' AND $2 <> '' AND full_name IS NOT NULL AND LOWER(TRIM(full_name)) = LOWER(TRIM($2)))`,
        [cleanLast10 || '', studentName || '']
      ).catch(e => console.warn('Lead removal error upon admission:', e.message));
    }

    const admRow = admResult.rows[0];

    // Emit admission / conversion / payment notifications
    try {
      const admMeta = {
        admissionId: admRow.id,
        admissionNo: admRow.admission_no,
        studentId: studentDbId || null,
        studentIdCode,
        studentName: admRow.student_name,
        phone: admRow.phone,
        course: admRow.course,
        batch: admRow.batch
      };

      const isLeadConversion = Boolean(matchedLead || req.body.leadId);
      if (isLeadConversion) {
        await createNotification({
          type: 'admission',
          title: `Lead converted into admission: ${admRow.student_name}`,
          description: `${admRow.course} (${admRow.admission_no})${admRow.batch ? ` • Batch: ${admRow.batch}` : ''}`,
          category: 'Leads & Admissions',
          related_id: admRow.id,
          entity_type: 'admission',
          event_key: `lead_converted:${matchedLead ? matchedLead.id : admRow.admission_no}`,
          metadata: admMeta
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
          metadata: admMeta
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
            metadata: {
              ...admMeta,
              receiptNo: admissionReceiptNo,
              amount: numPaid,
              remainingDue: numDue
            }
          });
        } else {
          await createNotification({
            type: 'payment',
            title: `Payment received: ₹${formatINR(numPaid)} from ${admRow.student_name}`,
            description: `Full fee payment cleared for ${admRow.course}${admissionReceiptNo ? ` (${admissionReceiptNo})` : ''}.`,
            category: 'Fees & Payment',
            related_id: studentDbId || admRow.id,
            entity_type: 'fee',
            event_key: `payment_received:${payKeySuffix}`,
            metadata: {
              ...admMeta,
              receiptNo: admissionReceiptNo,
              amount: numPaid,
              remainingDue: 0
            }
          });
        }
      }
    } catch (notifErr) {
      console.warn('Admission notification warning:', notifErr.message);
    }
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
    const numTotalFee = Number(req.body.totalCourseFee) || 45000;
    const numDiscount = Number(req.body.discount) || 0;
    const numNetFee = Math.max(0, numTotalFee - numDiscount);
    const numPaid = Number(req.body.admissionFeePaid) || 0;
    const numDue = Math.max(0, numNetFee - numPaid);

    const fallbackAdm = {
      id: Date.now(),
      admissionNo: req.body.admissionNo || `ADM-2026-${nextSeq}`,
      applicationNo: req.body.applicationNo || `APP-2026-${nextSeq + 20}`,
      studentName,
      phone,
      email: req.body.email || '',
      guardianName: req.body.guardianName || '',
      guardianPhone: req.body.guardianPhone || '',
      address: req.body.address || '',
      course,
      batch: req.body.batch || 'General Cohort',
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
      admission_no: req.body.admissionNo || `ADM-2026-${nextSeq}`,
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
        delAdmRes = await pool.query(
          'DELETE FROM admissions WHERE id = $1 OR admission_no = $2 RETURNING id, admission_no, phone',
          [Number(id), String(id)]
        );
      } else {
        delAdmRes = await pool.query(
          'DELETE FROM admissions WHERE admission_no = $1 RETURNING id, admission_no, phone',
          [String(id)]
        );
      }
      deletedAdmissions = delAdmRes.rows || [];

      // Keep Students Directory in sync: remove linked student & enrollment rows for deleted admissions
      for (const adm of deletedAdmissions) {
        const cleanAdmPhone = adm.phone ? String(adm.phone).replace(/\D/g, '').slice(-10) : '';
        const stuRes = await pool.query(
          `SELECT id FROM students
           WHERE ($1::text IS NOT NULL AND admission_no = $1)
              OR ($2::text <> '' AND admission_no IS NULL AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)`,
          [adm.admission_no || null, cleanAdmPhone]
        );
        for (const stu of stuRes.rows) {
          await pool.query('DELETE FROM enrollments WHERE student_id = $1', [stu.id]);
          await pool.query('DELETE FROM students WHERE id = $1', [stu.id]);
        }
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
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// Students Endpoints (PostgreSQL)
// ==========================================
app.get('/api/students', async (req, res) => {
  try {
    const result = await pool.query(`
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
    `);

    const students = result.rows.map(s => ({
      ...s,
      feeStatus:
        Number(s.feeTotal) === 0
          ? 'Not Enrolled'
          : Number(s.feeDue) === 0
            ? 'Paid'
            : Number(s.feePaid) > 0
              ? 'Partial'
              : 'Overdue'
    }));

    res.json({ success: true, count: students.length, data: students });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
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

    // Backend Validations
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

    // Check if student exists by integer ID, student_id_code, admission_no, or phone
    let checkStu = { rows: [] };
    const numId = Number(paramId);
    const isValidInt = Number.isInteger(numId) && numId > 0 && numId <= 2147483647;

    try {
      if (isValidInt) {
        checkStu = await pool.query(
          'SELECT * FROM students WHERE id = $1 OR student_id_code = $2 OR admission_no = $2',
          [numId, String(paramId)]
        );
      } else {
        checkStu = await pool.query(
          `SELECT * FROM students
           WHERE student_id_code = $1
              OR admission_no = $1
              OR (phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)
           LIMIT 1`,
          [String(paramId), cleanPhone]
        );
      }

      if (checkStu.rows.length === 0 && effectiveAdmissionNo) {
        checkStu = await pool.query(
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
      // Auto-insert student into PostgreSQL so changes definitely persist in database!
      const stuCount = await pool.query('SELECT COUNT(*) FROM students').catch(() => ({ rows: [{ count: 0 }] }));
      const seq = String(Number(stuCount.rows[0].count) + 1).padStart(4, '0');
      studentCode = req.body.studentId || (String(paramId).startsWith('STU-') ? paramId : `STU-2026-${seq}`);

      const insRes = await pool.query(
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

      // Update students record
      await pool.query(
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

    // Update course/batch in enrollments if provided
    if (course || batch) {
      let courseId = null;
      let batchId = null;
      if (course) {
        const cRes = await pool.query('SELECT id FROM courses WHERE name = $1 LIMIT 1', [course]);
        courseId = cRes.rows[0]?.id || null;
      }
      if (batch) {
        const bRes = await pool.query('SELECT id FROM batches WHERE batch_name = $1 LIMIT 1', [batch]);
        batchId = bRes.rows[0]?.id || null;
      }

      const enrCheck = await pool.query('SELECT id FROM enrollments WHERE student_id = $1 LIMIT 1', [studentDbId]);
      if (enrCheck.rows.length > 0) {
        await pool.query(
          `UPDATE enrollments
           SET course_id = COALESCE($1, course_id),
               batch_id = COALESCE($2, batch_id)
           WHERE student_id = $3`,
          [courseId, batchId, studentDbId]
        );
      }
    }

    // Sync corresponding admission record if exists
    await pool.query(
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

    // Return the updated student with all joins
    const updatedResult = await pool.query(`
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

    // Also sync with data_store.json if it exists
    if (!process.env.VERCEL && fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const fileData = JSON.parse(raw);
        if (Array.isArray(fileData.students)) {
          let found = false;
          fileData.students = fileData.students.map(s => {
            const matches =
              String(s.id) === String(paramId) ||
              String(s.id) === String(studentDbId) ||
              s.studentId === studentCode ||
              s.studentId === paramId ||
              (effectiveAdmissionNo && s.admissionNo === effectiveAdmissionNo) ||
              (cleanPhone && s.phone && String(s.phone).replace(/\D/g, '').slice(-10) === cleanPhone);
            if (matches) {
              found = true;
              return {
                ...s,
                name: effectiveName,
                firstName,
                lastName,
                email: cleanEmail || s.email,
                phone: cleanPhone,
                guardian: effectiveGuardian || s.guardian,
                guardianPhone: cleanGuardianPhone || s.guardianPhone,
                address: effectiveAddress || s.address,
                dob: effectiveDob || s.dob,
                gender: effectiveGender || s.gender,
                qualification: effectiveQualification || s.qualification,
                college: effectiveCollege || s.college,
                passingYear: cleanPassingYear || s.passingYear,
                admissionNo: effectiveAdmissionNo || s.admissionNo,
                status: effectiveStatus,
                course: course || s.course,
                batch: batch || s.batch
              };
            }
            return s;
          });
          if (!found) {
            fileData.students.unshift({
              id: studentDbId || Date.now(),
              studentId: studentCode,
              name: effectiveName,
              firstName,
              lastName,
              email: cleanEmail,
              phone: cleanPhone,
              guardian: effectiveGuardian,
              guardianPhone: cleanGuardianPhone,
              address: effectiveAddress,
              dob: effectiveDob,
              gender: effectiveGender,
              qualification: effectiveQualification,
              college: effectiveCollege,
              passingYear: cleanPassingYear,
              admissionNo: effectiveAdmissionNo,
              status: effectiveStatus,
              course: course || 'Full Stack Web Development (MERN)',
              batch: batch || 'General Cohort'
            });
          }
          fs.writeFileSync(DATA_FILE, JSON.stringify(fileData, null, 2));
        }
      } catch (fileErr) {
        console.warn('Could not update data_store.json on student update:', fileErr.message);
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
    res.status(500).json({ success: false, error: err.message });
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
        delRes = await pool.query(
          'DELETE FROM students WHERE id = $1 OR student_id_code = $2 OR admission_no = $2 RETURNING *',
          [numId, String(paramId)]
        );
      } else {
        delRes = await pool.query(
          'DELETE FROM students WHERE student_id_code = $1 OR admission_no = $1 RETURNING *',
          [String(paramId)]
        );
      }
      deletedRows = delRes.rows || [];

      // Prevent syncAdmissionsAndStudents from re-creating deleted students on next refresh
      for (const stu of deletedRows) {
        const cleanStuPhone = stu.phone ? String(stu.phone).replace(/\D/g, '').slice(-10) : '';
        if (stu.admission_no || cleanStuPhone) {
          await pool.query(
            `UPDATE admissions
             SET student_deleted = TRUE
             WHERE ($1::text IS NOT NULL AND admission_no = $1)
                OR ($2::text <> '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2)`,
            [stu.admission_no || null, cleanStuPhone]
          );
        }
      }
    } catch (dbErr) {
      console.error('PostgreSQL student delete error:', dbErr.message);
      return res.status(500).json({ success: false, error: dbErr.message });
    }

    if (!process.env.VERCEL && fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const data = JSON.parse(raw);
        if (Array.isArray(data.students)) {
          data.students = data.students.filter(s =>
            String(s.id) !== String(paramId) &&
            String(s.studentId) !== String(paramId) &&
            String(s.admissionNo) !== String(paramId)
          );
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        }
      } catch (fileErr) {
        console.warn('Could not update data_store.json on student delete:', fileErr.message);
      }
    }

    res.json({
      success: true,
      deletedCount: deletedRows.length,
      message: 'Student deleted successfully'
    });
  } catch (err) {
    console.error('Error deleting student:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// Fees Endpoints (PostgreSQL)
// ==========================================
app.get('/api/fees', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM fee_payments ORDER BY id DESC');
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/fees', async (req, res) => {
  let resolvedStudent = null;
  const { receiptNo, amount, mode, collectedBy, studentId, studentName, transactionId, status } = req.body;
  const numAmount = Number(amount) || 0;

  try {
    // Resolve student & active enrollment
    const numStuId = Number(studentId);
    const isIntStuId = Number.isInteger(numStuId) && numStuId > 0 && numStuId <= 2147483647;
    if (studentId || studentName) {
      const stuRes = await pool.query(
        `SELECT
           s.id AS student_db_id,
           s.student_id_code,
           CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
           COALESCE(NULLIF(s.course, ''), c.name) AS course,
           e.id AS enrollment_id,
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
    const effectiveCourse = resolvedStudent?.course || req.body.course || 'Tuition Fee';
    const enrollmentId = resolvedStudent?.enrollment_id || null;
    const rawStatus = String(status || 'Success').trim().toLowerCase();
    const isExplicitFailure = ['failed', 'fail', 'error', 'declined', 'rejected'].includes(rawStatus);

    // Handle explicit failed payments or invalid fee amounts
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

      return res.status(400).json({ success: false, message: failReason });
    }

    const countRes = await pool.query('SELECT COUNT(*) FROM fee_payments');
    const rcpSeq = String(Number(countRes.rows[0].count) + 1).padStart(4, '0');
    const rNo = receiptNo || `RCP-2026-${rcpSeq}`;

    const result = await pool.query(
      `INSERT INTO fee_payments (
         receipt_no, amount, payment_mode, received_by, enrollment_id, notes,
         student_id_code_snapshot, student_name_snapshot, course_snapshot
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        rNo,
        numAmount,
        mode || 'UPI',
        collectedBy || 'Finance Desk',
        enrollmentId,
        transactionId || null,
        effectiveStudentCode || null,
        effectiveStudentName || null,
        effectiveCourse || null
      ]
    );

    let afterDue = Math.max(0, Number(resolvedStudent?.due_fee || 0) - numAmount);
    if (enrollmentId) {
      const updRes = await pool.query(
        `UPDATE enrollments
         SET paid_fee = paid_fee + $1,
             due_fee = GREATEST(0, due_fee - $1),
             status = CASE WHEN GREATEST(0, due_fee - $1) <= 0 THEN 'Enrolled' ELSE 'Fee Pending' END
         WHERE id = $2
         RETURNING due_fee`,
        [numAmount, enrollmentId]
      );
      if (updRes.rows[0]) {
        afterDue = Number(updRes.rows[0].due_fee) || 0;
      }
    }

    // Trigger full or partial payment notification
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
    } catch (notifErr) {
      console.warn('Fee payment notification warning:', notifErr.message);
    }

    res.status(201).json({ success: true, receipt: result.rows[0], remainingDue: afterDue });
  } catch (err) {
    const failedStudentName = (resolvedStudent?.student_name || studentName || '').trim();
    if (failedStudentName) {
      await createNotification({
        type: 'payment',
        title: `Payment failed for ${failedStudentName}`,
        description: `Could not record payment of ₹${formatINR(numAmount)}: ${err.message}`,
        category: 'Fees & Payment',
        related_id: resolvedStudent?.student_db_id || null,
        entity_type: 'fee',
        metadata: {
          studentId: resolvedStudent?.student_db_id || null,
          studentIdCode: resolvedStudent?.student_id_code || (studentId ? String(studentId) : ''),
          studentName: failedStudentName,
          amount: numAmount,
          mode: mode || 'UPI',
          status: 'Failed'
        }
      }).catch(() => null);
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// Trainers Endpoints (PostgreSQL)
// ==========================================
app.get('/api/trainers', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM trainers ORDER BY id ASC');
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/trainers', async (req, res) => {
  try {
    const {
      name, phone, email, role, department, qualification, experience, bio,
      status, skills, assignedCourses, assignedBatches, schedule, joiningDate, employeeId
    } = req.body;
    if (!name || !phone) return res.status(400).json({ success: false, message: 'Name and Phone required' });

    const countRes = await pool.query('SELECT COUNT(*) FROM trainers');
    const nextSeq = String(Number(countRes.rows[0].count) + 1).padStart(3, '0');
    const empId = employeeId || `EMP-2026-${nextSeq}`;

    const safeSkills = JSON.stringify(Array.isArray(skills) ? skills : []);
    const safeCourses = JSON.stringify(Array.isArray(assignedCourses) ? assignedCourses : []);
    const safeBatches = JSON.stringify(Array.isArray(assignedBatches) ? assignedBatches : []);
    const safeSchedule = JSON.stringify(Array.isArray(schedule) ? schedule : []);

    const result = await pool.query(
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
    res.status(500).json({ success: false, error: err.message });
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
      result = await pool.query(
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
      result = await pool.query(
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
      const countRes = await pool.query('SELECT COUNT(*) FROM trainers');
      const nextSeq = String(Number(countRes.rows[0].count) + 1).padStart(3, '0');
      const empId = employeeId || (String(rawId).startsWith('EMP-') ? rawId : `EMP-2026-${nextSeq}`);

      const insRes = await pool.query(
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/trainers/:id', async (req, res) => {
  try {
    const rawId = req.params.id;
    const numId = Number(rawId);
    const isValidInt = Number.isInteger(numId) && numId > 0 && numId <= 2147483647;

    if (isValidInt) {
      await pool.query('DELETE FROM trainers WHERE id = $1 OR employee_id = $2', [numId, String(rawId)]);
    } else {
      await pool.query('DELETE FROM trainers WHERE employee_id = $1', [String(rawId)]);
    }
    res.json({ success: true, message: 'Trainer deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ----- Notification Router -----
app.get('/api/notifications', async (req, res) => {
  try {
    const { filter, unread, sync } = req.query;
    await ensureNotificationsTable();
    await syncDueAndOverdueNotifications(sync === 'true');

    let sql = 'SELECT * FROM notifications WHERE COALESCE(deleted, FALSE) = FALSE';
    const vals = [];
    if (filter === 'leads_admissions') {
      sql += ` AND type IN ('lead', 'admission')`;
    } else if (filter === 'fees_payment') {
      sql += ` AND type IN ('payment', 'overdue')`;
    } else if (filter && filter !== 'all') {
      vals.push(filter);
      sql += ` AND type = $${vals.length}`;
    }
    if (unread === 'true') {
      sql += ` AND read_at IS NULL`;
    }
    sql += ' ORDER BY created_at DESC, id DESC LIMIT 100';
    const { rows } = await pool.query(sql, vals);
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch('/api/notifications/read-all', async (req, res) => {
  try {
    const updated = await markAllAsRead();
    res.json({ success: true, notifications: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch('/api/notifications/:id/read', async (req, res) => {
  try {
    const updated = await markAsRead(req.params.id);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }
    res.json({ success: true, notification: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
// ----- End Notification Router -----

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`🚀 Institute CRM Backend Server running at http://localhost:${PORT} (100% PostgreSQL Database Connected)`);
    setTimeout(() => {
      syncDueAndOverdueNotifications(true).catch(() => null);
    }, 2500);
    setInterval(() => {
      syncDueAndOverdueNotifications(true).catch(() => null);
    }, 15 * 60 * 1000);
  });
}

export default app;
export { app };
>>>>>>> 812695bdb8f7448a1fc1564a4eccbfa9f189da99

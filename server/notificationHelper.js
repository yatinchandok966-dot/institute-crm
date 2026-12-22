import { pool, withDbContext } from './db.js';
import {
  sendFeeInstallmentAlertEmail,
  sendLeadCourseReminderEmail,
  sendDemoLifecycleEmail,
  sendBatchFullTrainerEmail,
  hasSentEmailForEvent,
  isDeliverableEmail,
} from './services/emailService.js';
import { ensureEmailTables } from './utils/emailTables.js';
import { ensureTimelineTables } from './utils/timelineTables.js';
import { ensureDemoTables } from './utils/demoTables.js';

const IST_TIMEZONE = 'Asia/Kolkata';

const TERMINAL_LEAD_STATUSES = new Set([
  'converted',
  'admitted',
  'lead confirmed (admitted)',
  'converted / lost',
  'lost',
  'closed',
  'not interested',
  'junk',
  'dead'
]);

const UNASSIGNED_COUNSELORS = new Set([
  '',
  'unassigned',
  'admissions desk',
  'none',
  'n/a',
  'na'
]);

let schemaEnsured = false;
let schemaEnsurePromise = null;
let lastSyncAt = 0;
let activeSyncPromise = null;
const SYNC_COOLDOWN_MS = 60 * 1000; // 60s throttle between full DB scans

export function getTodayISTDateStr(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
}

export function toISTDateStr(val) {
  if (!val) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (dmy) {
      const [, dd, mm, yyyy] = dmy;
      return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    }
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) return getTodayISTDateStr(parsed);
    return null;
  }
  if (val instanceof Date && !isNaN(val.getTime())) {
    return getTodayISTDateStr(val);
  }
  return null;
}

export function addMonthsToYMD(ymd, months) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCMonth(dt.getUTCMonth() + months);
  return dt.toISOString().slice(0, 10);
}

export function isValidEmployeeAssignee(name) {
  if (!name) return false;
  return !UNASSIGNED_COUNSELORS.has(String(name).trim().toLowerCase());
}

export function isConvertedLeadStatus(status) {
  if (!status) return false;
  const s = String(status).trim().toLowerCase();
  return s === 'converted' || s === 'admitted' || s === 'lead confirmed (admitted)';
}

export function isLostLeadStatus(status) {
  if (!status) return false;
  const s = String(status).trim().toLowerCase();
  return s === 'converted / lost' || s === 'lost';
}

export function isTerminalLeadStatus(status) {
  if (!status) return false;
  return TERMINAL_LEAD_STATUSES.has(String(status).trim().toLowerCase());
}

export function formatINR(amount) {
  const num = Math.round(Number(amount) || 0);
  return num.toLocaleString('en-IN');
}

export async function ensureNotificationsTable() {
  if (schemaEnsured) return;
  if (schemaEnsurePromise) return schemaEnsurePromise;

  schemaEnsurePromise = (async () => {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS notifications (
          id            BIGSERIAL PRIMARY KEY,
          type          TEXT NOT NULL,
          title         TEXT NOT NULL,
          description   TEXT,
          category      TEXT,
          related_id    BIGINT,
          entity_type   TEXT,
          event_key     TEXT,
          metadata      JSONB DEFAULT '{}'::jsonb,
          created_at    TIMESTAMP WITH TIME ZONE DEFAULT now(),
          read_at       TIMESTAMP WITH TIME ZONE,
          deleted       BOOLEAN DEFAULT FALSE
        );
      `);
      await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS entity_type TEXT;`);
      await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_key TEXT;`);
      await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications (read_at) WHERE read_at IS NULL;`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_notifications_type ON notifications (type);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications (created_at DESC);`);
      await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_event_key_unique ON notifications (event_key) WHERE event_key IS NOT NULL;`);
      schemaEnsured = true;
    } catch (err) {
      console.warn('Notifications table check warning:', err.message);
    } finally {
      schemaEnsurePromise = null;
    }
  })();

  return schemaEnsurePromise;
}

/**
 * Insert a notification record idempotently using optional event_key.
 * Returns the created row, or null if deduplicated via event_key conflict.
 */
export async function createNotification({
  type,
  title,
  description = '',
  category = null,
  related_id = null,
  entity_type = null,
  event_key = null,
  metadata = {}
}) {
  await ensureNotificationsTable();

  const numericRelatedId =
    related_id !== null && related_id !== undefined && Number.isFinite(Number(related_id))
      ? Number(related_id)
      : null;

  const metaJson = JSON.stringify(metadata && typeof metadata === 'object' ? metadata : {});

  if (event_key) {
    const sql = `
      INSERT INTO notifications (type, title, description, category, related_id, entity_type, event_key, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
      ON CONFLICT (event_key) WHERE event_key IS NOT NULL DO NOTHING
      RETURNING *;
    `;
    const vals = [type, title, description, category, numericRelatedId, entity_type, String(event_key), metaJson];
    const { rows } = await pool.query(sql, vals);
    return rows[0] || null;
  }

  const sql = `
    INSERT INTO notifications (type, title, description, category, related_id, entity_type, metadata)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
    RETURNING *;
  `;
  const vals = [type, title, description, category, numericRelatedId, entity_type, metaJson];
  const { rows } = await pool.query(sql, vals);
  return rows[0] || null;
}

export async function markAsRead(id) {
  await ensureNotificationsTable();
  const sql = `UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 RETURNING *;`;
  const { rows } = await pool.query(sql, [id]);
  return rows[0];
}

export async function markAllAsRead() {
  await ensureNotificationsTable();
  const sql = `UPDATE notifications SET read_at = now() WHERE read_at IS NULL AND COALESCE(deleted, FALSE) = FALSE RETURNING *;`;
  const { rows } = await pool.query(sql);
  return rows;
}

export async function deleteNotification(id) {
  await ensureNotificationsTable();
  const sql = `UPDATE notifications SET deleted = TRUE WHERE id = $1 AND COALESCE(deleted, FALSE) = FALSE RETURNING *;`;
  const { rows } = await pool.query(sql, [id]);
  return rows[0];
}

export async function clearReadNotifications() {
  await ensureNotificationsTable();
  const sql = `UPDATE notifications SET deleted = TRUE WHERE read_at IS NOT NULL AND COALESCE(deleted, FALSE) = FALSE RETURNING id;`;
  const { rows } = await pool.query(sql);
  return rows;
}

/**
 * Determine the next unpaid installment due date & amount for an enrollment.
 * Mirrors AdmissionModal.jsx payment plans so schedules stay consistent.
 */
export function computeNextInstallmentDueInfo({
  enrollmentDate,
  admissionDate,
  totalFee,
  discount,
  initialPaidFee,
  currentPaidFee,
  dueFee,
  paymentPlan
}) {
  const remaining = Math.max(0, Number(dueFee) || 0);
  if (remaining <= 0) return null;

  const baseYmd = toISTDateStr(admissionDate) || toISTDateStr(enrollmentDate);
  if (!baseYmd) return null;

  const netFee = Math.max(0, (Number(totalFee) || 0) - (Number(discount) || 0));
  const paidNow = Math.max(0, Number(currentPaidFee) || 0);
  const initialPaid = initialPaidFee !== undefined && initialPaidFee !== null
    ? Math.min(netFee, Math.max(0, Number(initialPaidFee) || 0))
    : 0;
  const plan = String(paymentPlan || '');

  const balanceAfterAdmission = Math.max(0, netFee - initialPaid);

  // Build ordered installment tranches matching AdmissionModal.jsx
  const tranches = [];
  if (plan.includes('Full') || plan.includes('One-Time')) {
    tranches.push({ number: '1 of 1', monthsAhead: 0, amount: netFee });
  } else if (plan.includes('2 Installments')) {
    tranches.push({ number: '1 of 2', monthsAhead: 0, amount: initialPaid });
    tranches.push({ number: '2 of 2', monthsAhead: 1, amount: balanceAfterAdmission });
  } else if (plan.includes('3 Installments')) {
    const inst2 = Math.round(balanceAfterAdmission / 2);
    const inst3 = Math.max(0, balanceAfterAdmission - inst2);
    tranches.push({ number: '1 of 3', monthsAhead: 0, amount: initialPaid });
    tranches.push({ number: '2 of 3', monthsAhead: 1, amount: inst2 });
    tranches.push({ number: '3 of 3', monthsAhead: 2, amount: inst3 });
  } else if (plan.includes('Monthly') || plan.includes('EMI') || plan.includes('4')) {
    const emiPerMonth = balanceAfterAdmission > 0 ? Math.round(balanceAfterAdmission / 3) : 0;
    const lastMonth = Math.max(0, balanceAfterAdmission - emiPerMonth * 2);
    tranches.push({ number: '1 of 4', monthsAhead: 0, amount: initialPaid });
    tranches.push({ number: '2 of 4', monthsAhead: 1, amount: emiPerMonth });
    tranches.push({ number: '3 of 4', monthsAhead: 2, amount: emiPerMonth });
    tranches.push({ number: '4 of 4', monthsAhead: 3, amount: lastMonth });
  } else {
    // Fallback if no explicit plan stored on older rows: 1 installment due 30 days / 1 month from enrollment, or day 0 if upfront
    tranches.push({ number: '1 of 1', monthsAhead: 0, amount: netFee > 0 ? netFee : remaining });
  }

  let cumulative = 0;
  for (const tranche of tranches) {
    if (tranche.amount <= 0) continue;
    cumulative += tranche.amount;
    if (paidNow + 0.01 < cumulative) {
      const dueDateYmd = addMonthsToYMD(baseYmd, tranche.monthsAhead);
      if (!dueDateYmd) return null;
      return {
        installmentNumber: tranche.number,
        dueDateYmd,
        installmentAmount: Math.min(remaining, Math.max(0, cumulative - paidNow)),
        remainingDue: remaining,
        paymentPlan: plan || 'Standard Fee Schedule'
      };
    }
  }

  // Fallback if due_fee > 0 despite tranche rounding
  return {
    installmentNumber: tranches[tranches.length - 1]?.number || '1 of 1',
    dueDateYmd: addMonthsToYMD(baseYmd, tranches[tranches.length - 1]?.monthsAhead || 0),
    installmentAmount: remaining,
    remainingDue: remaining,
    paymentPlan: plan || 'Standard Fee Schedule'
  };
}

/**
 * Mark active pending/due/overdue fee notifications for an enrollment as resolved (read)
 * when the student's fee balance reaches 0.
 */
export async function resolveEnrollmentFeeNotifications(enrollmentId) {
  if (!enrollmentId) return;
  await ensureNotificationsTable();
  const idStr = String(enrollmentId);
  await pool.query(
    `UPDATE notifications
     SET read_at = COALESCE(read_at, now()),
         description = CASE
           WHEN description LIKE '%• Paid in full%' THEN description
           ELSE CONCAT(COALESCE(description, ''), ' • Paid in full')
         END
     WHERE COALESCE(deleted, FALSE) = FALSE
       AND (
         event_key = $1
         OR event_key LIKE $2
         OR event_key LIKE $3
       )`,
    [`fee_pending:${idStr}`, `fee_due_today:${idStr}:%`, `fee_overdue:${idStr}:%`]
  );
}

/**
 * Evaluate and synchronize Pending Fees, Fee Collection Reminder (due today),
 * and Overdue Fee Reminder for a single enrollment row.
 */
export async function evaluateEnrollmentFeeNotifications(row, todayYmd = getTodayISTDateStr()) {
  if (!row || !row.enrollment_id) return;

  const effectiveTotal =
    Number(row.total_fee) ||
    Number(row.course_fee_amount) ||
    Number(row.admission_total_fee) ||
    0;
  const effectiveDiscount = Number(row.discount) || Number(row.admission_discount) || 0;
  const effectivePaid = Math.max(0, Number(row.paid_fee) || 0);
  const effectiveDue =
    row.due_fee !== null && row.due_fee !== undefined
      ? Math.max(0, Number(row.due_fee))
      : Math.max(0, effectiveTotal - effectiveDiscount - effectivePaid);

  if (effectiveDue <= 0) {
    await resolveEnrollmentFeeNotifications(row.enrollment_id);
    return;
  }

  const studentName = (row.student_name || 'Student').trim();
  const courseName = row.course || 'course tuition';
  const dueInfo = computeNextInstallmentDueInfo({
    enrollmentDate: row.enrollment_date,
    admissionDate: row.admission_date,
    totalFee: effectiveTotal,
    discount: effectiveDiscount,
    initialPaidFee: row.admission_fee_paid,
    currentPaidFee: effectivePaid,
    dueFee: effectiveDue,
    paymentPlan: row.payment_plan
  });

  const pendingTitle = `Pending fees: ${studentName} (₹${formatINR(effectiveDue)} due)`;
  const pendingDesc = dueInfo?.dueDateYmd
    ? `Outstanding balance of ₹${formatINR(effectiveDue)} for ${courseName} (Next due: ${dueInfo.dueDateYmd}).`
    : `Outstanding balance of ₹${formatINR(effectiveDue)} for ${courseName}.`;

  const pendingMeta = {
    studentId: row.student_id,
    studentIdCode: row.student_id_code || '',
    studentName,
    admissionNo: row.admission_no || '',
    course: row.course || '',
    dueDate: dueInfo?.dueDateYmd || null,
    dueAmount: effectiveDue,
    paidAmount: effectivePaid,
    totalFee: Math.max(0, effectiveTotal - effectiveDiscount),
    installmentAmount: dueInfo?.installmentAmount || effectiveDue,
    installmentNumber: dueInfo?.installmentNumber || '1 of 1'
  };

  // 1. Pending Fees notification (one per enrollment; updates amount in place on partial payment)
  const pendingKey = `fee_pending:${row.enrollment_id}`;
  const updatedPending = await pool.query(
    `UPDATE notifications
     SET title = $1,
         description = $2,
         metadata = $3::jsonb
     WHERE event_key = $4
       AND COALESCE(deleted, FALSE) = FALSE
     RETURNING id`,
    [pendingTitle, pendingDesc, JSON.stringify(pendingMeta), pendingKey]
  );

  if (updatedPending.rows.length === 0) {
    await createNotification({
      type: 'payment',
      title: pendingTitle,
      description: pendingDesc,
      category: 'Fees & Payment',
      related_id: row.student_id,
      entity_type: 'fee',
      event_key: pendingKey,
      metadata: pendingMeta
    });
  }

  if (!dueInfo || !dueInfo.dueDateYmd || dueInfo.dueDateYmd > todayYmd) return;

  // 2. Fee Collection Reminder (due today) or Overdue Fee Reminder (past due date)
  const studentEmail = (row.student_email || '').trim();
  if (dueInfo.dueDateYmd === todayYmd) {
    const dueKey = `fee_due_today:${row.enrollment_id}:${todayYmd}`;
    const dueDesc = `Installment (${dueInfo.installmentNumber}) of ₹${formatINR(dueInfo.installmentAmount)} is due today for ${courseName}.`;
    const updDue = await pool.query(
      `UPDATE notifications
       SET description = $1,
           metadata = $2::jsonb
       WHERE event_key = $3
         AND COALESCE(deleted, FALSE) = FALSE
       RETURNING id`,
      [dueDesc, JSON.stringify(pendingMeta), dueKey]
    );
    if (updDue.rows.length === 0) {
      const createdDue = await createNotification({
        type: 'payment',
        title: `Fee installment due today: ${studentName}`,
        description: dueDesc,
        category: 'Fees & Payment',
        related_id: row.student_id,
        entity_type: 'fee',
        event_key: dueKey,
        metadata: pendingMeta
      });
      if (createdDue && isDeliverableEmail(studentEmail)) {
        await sendFeeInstallmentAlertEmail({
          eventKey: dueKey,
          alertKind: 'due_today',
          toEmail: studentEmail,
          studentName,
          studentIdCode: row.student_id_code || '',
          course: courseName,
          installmentNumber: dueInfo.installmentNumber,
          installmentAmount: dueInfo.installmentAmount,
          remainingDue: effectiveDue,
          dueDate: dueInfo.dueDateYmd,
          studentId: row.student_id,
        }).catch((err) => console.warn('Fee due-today alert email warning:', err.message));
      }
    }
  } else {
    const overdueKey = `fee_overdue:${row.enrollment_id}:${dueInfo.dueDateYmd}`;
    const overdueDesc = `Balance of ₹${formatINR(dueInfo.remainingDue)} (${dueInfo.installmentNumber}) has remained unpaid since ${dueInfo.dueDateYmd}.`;
    const updOverdue = await pool.query(
      `UPDATE notifications
       SET description = $1,
           metadata = $2::jsonb
       WHERE event_key = $3
         AND COALESCE(deleted, FALSE) = FALSE
       RETURNING id`,
      [overdueDesc, JSON.stringify(pendingMeta), overdueKey]
    );
    if (updOverdue.rows.length === 0) {
      const createdOverdue = await createNotification({
        type: 'overdue',
        title: `Fee payment overdue: ${studentName}`,
        description: overdueDesc,
        category: 'Fees & Payment',
        related_id: row.student_id,
        entity_type: 'fee',
        event_key: overdueKey,
        metadata: pendingMeta
      });
      if (createdOverdue && isDeliverableEmail(studentEmail)) {
        await sendFeeInstallmentAlertEmail({
          eventKey: overdueKey,
          alertKind: 'overdue',
          toEmail: studentEmail,
          studentName,
          studentIdCode: row.student_id_code || '',
          course: courseName,
          installmentNumber: dueInfo.installmentNumber,
          installmentAmount: dueInfo.installmentAmount,
          remainingDue: dueInfo.remainingDue,
          dueDate: dueInfo.dueDateYmd,
          studentId: row.student_id,
        }).catch((err) => console.warn('Fee overdue alert email warning:', err.message));
      }
    }
  }
}

/**
 * Re-fetch a single enrollment by ID and synchronize its fee notifications.
 * Called immediately after fee payments, admissions, or fee reversals.
 */
let cachedHasLifecycleCols = null;
async function hasLifecycleColumns() {
  if (cachedHasLifecycleCols === true) return true;
  try {
    const r = await pool.query(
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

export async function syncEnrollmentFeeNotificationsById(enrollmentId) {
  if (!enrollmentId) return;
  try {
    await ensureNotificationsTable();
    const hasLifecycle = await hasLifecycleColumns();
    const lifecycleFilter = hasLifecycle
      ? `AND COALESCE(e.lifecycle_status, 'Active') NOT IN ('Dropped', 'Completed')`
      : '';
    const res = await pool.query(
      `SELECT
         e.id AS enrollment_id,
         e.student_id,
         e.total_fee,
         e.discount,
         e.paid_fee,
         e.due_fee,
         e.enrollment_date,
         c.fee_amount AS course_fee_amount,
         s.student_id_code,
         CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
         COALESCE(NULLIF(s.email, ''), a.email) AS student_email,
         s.admission_no,
         s.phone,
         COALESCE(NULLIF(s.course, ''), c.name, a.course) AS course,
         a.admission_date,
         a.admission_fee_paid,
         a.total_course_fee AS admission_total_fee,
         a.discount AS admission_discount,
         a.payment_plan,
         a.status AS admission_status
       FROM enrollments e
       JOIN students s ON e.student_id = s.id
       LEFT JOIN courses c ON e.course_id = c.id
       LEFT JOIN LATERAL (
         SELECT admission_no, email, admission_date, admission_fee_paid, total_course_fee, discount, payment_plan, course, status, student_deleted, deleted_at
         FROM admissions adm
         WHERE (s.admission_no IS NOT NULL AND adm.admission_no = s.admission_no)
            OR (s.phone IS NOT NULL AND s.phone <> '' AND RIGHT(REGEXP_REPLACE(adm.phone, '[^0-9]', '', 'g'), 10) = RIGHT(REGEXP_REPLACE(s.phone, '[^0-9]', '', 'g'), 10))
         ORDER BY (adm.admission_no = s.admission_no) DESC, adm.id DESC
         LIMIT 1
       ) a ON TRUE
       WHERE e.id = $1
         AND e.deleted_at IS NULL
         AND s.deleted_at IS NULL
         ${lifecycleFilter}
         AND (a.admission_no IS NULL OR (COALESCE(a.student_deleted, FALSE) = FALSE AND a.deleted_at IS NULL AND COALESCE(a.status, '') NOT IN ('Cancelled', 'Rejected')))
       LIMIT 1`,
      [enrollmentId]
    );
    if (res.rows[0]) {
      await evaluateEnrollmentFeeNotifications(res.rows[0]);
    }
  } catch (err) {
    console.warn('Enrollment fee notification sync warning:', err.message);
  }
}

/**
 * Evaluate a single lead row for follow-up due today / overdue and emit idempotently.
 */
export async function checkLeadFollowUpNotification(leadRow, todayYmd = getTodayISTDateStr()) {
  if (!leadRow || !leadRow.id) return null;
  if (leadRow.deleted_at || leadRow.converted_at) return null;
  if (isTerminalLeadStatus(leadRow.lead_status)) return null;

  const followUpYmd = toISTDateStr(leadRow.next_follow_up_date);
  if (!followUpYmd) return null;

  const leadName = (leadRow.full_name || leadRow.name || 'Lead').trim();
  const cleanPhone = String(leadRow.phone || '').replace(/\D/g, '').slice(-10);

  // Skip if lead already converted to an active admission (by phone or name)
  const admCheck = await pool.query(
    `SELECT 1 FROM admissions
     WHERE COALESCE(student_deleted, FALSE) = FALSE
       AND deleted_at IS NULL
       AND (
         ($1 <> '' AND phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $1)
         OR ($1 = '' AND LOWER(TRIM(student_name)) = LOWER(TRIM($2)))
       )
     LIMIT 1`,
    [cleanPhone, leadName]
  );
  if (admCheck.rows.length > 0) return null;

  // Check if a call log / completion already happened on or after the scheduled follow-up date (in IST)
  const callCheck = await pool.query(
    `SELECT 1 FROM lead_call_history
     WHERE lead_id = $1
       AND TO_CHAR(call_time AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') >= $2
     LIMIT 1`,
    [leadRow.id, followUpYmd]
  );
  if (callCheck.rows.length > 0) return null;

  const meta = {
    leadId: leadRow.id,
    leadName,
    phone: leadRow.phone || '',
    course: leadRow.interested_course || '',
    followUpDate: followUpYmd,
    counselor: leadRow.assigned_counsellor || ''
  };

  if (followUpYmd === todayYmd) {
    return createNotification({
      type: 'lead',
      title: `Follow-up due today: ${leadName}`,
      description: `${leadRow.interested_course || 'Inquiry'} follow-up scheduled for today${leadRow.assigned_counsellor ? ` • Assigned to ${leadRow.assigned_counsellor}` : ''}.`,
      category: 'Leads & Admissions',
      related_id: leadRow.id,
      entity_type: 'lead',
      event_key: `lead_followup_due:${leadRow.id}:${todayYmd}`,
      metadata: meta
    });
  }

  if (followUpYmd < todayYmd) {
    return createNotification({
      type: 'lead',
      title: `Follow-up overdue: ${leadName}`,
      description: `Follow-up scheduled for ${followUpYmd} has not been completed${leadRow.interested_course ? ` (${leadRow.interested_course})` : ''}.`,
      category: 'Leads & Admissions',
      related_id: leadRow.id,
      entity_type: 'lead',
      event_key: `lead_followup_overdue:${leadRow.id}:${followUpYmd}`,
      metadata: meta
    });
  }

  return null;
}

/**
 * Scan active leads and pending fee enrollments for due-today & overdue notifications.
 * Throttled by SYNC_COOLDOWN_MS unless force=true.
 */
export async function syncDueAndOverdueNotifications(force = false) {
  const nowMs = Date.now();
  if (!force && nowMs - lastSyncAt < SYNC_COOLDOWN_MS) {
    return;
  }
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    try {
      await ensureNotificationsTable();
      const todayYmd = getTodayISTDateStr();

      // 0. Automatically mark active leads with due-today or overdue follow-up as 'Follow-up Required'
      await pool.query(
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
      ).catch(() => null);

      // 1. Check all active leads with a scheduled follow-up date today or earlier
      const leadsRes = await pool.query(`
        SELECT l.*
        FROM leads l
        WHERE l.deleted_at IS NULL
          AND l.converted_at IS NULL
          AND l.next_follow_up_date IS NOT NULL
          AND LOWER(COALESCE(l.lead_status, '')) NOT IN (
            'converted', 'admitted', 'lead confirmed (admitted)', 'converted / lost', 'lost', 'closed', 'not interested', 'junk', 'dead'
          )
          AND NOT EXISTS (
            SELECT 1 FROM admissions a
            WHERE COALESCE(a.student_deleted, FALSE) = FALSE
              AND a.deleted_at IS NULL
              AND l.phone IS NOT NULL
              AND LENGTH(REGEXP_REPLACE(l.phone, '[^0-9]', '', 'g')) >= 10
              AND RIGHT(REGEXP_REPLACE(a.phone, '[^0-9]', '', 'g'), 10) = RIGHT(REGEXP_REPLACE(l.phone, '[^0-9]', '', 'g'), 10)
          )
          AND NOT EXISTS (
            SELECT 1 FROM lead_call_history ch
            WHERE ch.lead_id = l.id
              AND TO_CHAR(ch.call_time AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') >= TO_CHAR(l.next_follow_up_date AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
          )
      `);

      for (const lead of leadsRes.rows) {
        const followUpYmd = toISTDateStr(lead.next_follow_up_date);
        if (!followUpYmd || followUpYmd > todayYmd) continue;

        const leadName = (lead.full_name || 'Lead').trim();
        const meta = {
          leadId: lead.id,
          leadName,
          phone: lead.phone || '',
          course: lead.interested_course || '',
          followUpDate: followUpYmd,
          counselor: lead.assigned_counsellor || ''
        };

        if (followUpYmd === todayYmd) {
          await createNotification({
            type: 'lead',
            title: `Follow-up due today: ${leadName}`,
            description: `${lead.interested_course || 'Inquiry'} follow-up scheduled for today${lead.assigned_counsellor ? ` • Assigned to ${lead.assigned_counsellor}` : ''}.`,
            category: 'Leads & Admissions',
            related_id: lead.id,
            entity_type: 'lead',
            event_key: `lead_followup_due:${lead.id}:${todayYmd}`,
            metadata: meta
          });
        } else {
          await createNotification({
            type: 'lead',
            title: `Follow-up overdue: ${leadName}`,
            description: `Follow-up scheduled for ${followUpYmd} has not been completed${lead.interested_course ? ` (${lead.interested_course})` : ''}.`,
            category: 'Leads & Admissions',
            related_id: lead.id,
            entity_type: 'lead',
            event_key: `lead_followup_overdue:${lead.id}:${followUpYmd}`,
            metadata: meta
          });
        }
      }

      // 2. Check all active student enrollments (sync pending, due today, overdue, and auto-resolve paid)
      const hasLifecycle = await hasLifecycleColumns();
      const lifecycleFilter = hasLifecycle
        ? `AND COALESCE(e.lifecycle_status, 'Active') NOT IN ('Dropped', 'Completed')`
        : '';
      const enrollmentsRes = await pool.query(`
        SELECT
          e.id AS enrollment_id,
          e.student_id,
          e.total_fee,
          e.discount,
          e.paid_fee,
          e.due_fee,
          e.enrollment_date,
          c.fee_amount AS course_fee_amount,
          s.student_id_code,
          CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
          COALESCE(NULLIF(s.email, ''), a.email) AS student_email,
          s.admission_no,
          s.phone,
          COALESCE(NULLIF(s.course, ''), c.name, a.course) AS course,
          a.admission_date,
          a.admission_fee_paid,
          a.total_course_fee AS admission_total_fee,
          a.discount AS admission_discount,
          a.payment_plan,
          a.status AS admission_status
        FROM enrollments e
        JOIN students s ON e.student_id = s.id
        LEFT JOIN courses c ON e.course_id = c.id
        LEFT JOIN LATERAL (
          SELECT admission_no, email, admission_date, admission_fee_paid, total_course_fee, discount, payment_plan, course, status, student_deleted, deleted_at
          FROM admissions adm
          WHERE (s.admission_no IS NOT NULL AND adm.admission_no = s.admission_no)
             OR (s.phone IS NOT NULL AND s.phone <> '' AND RIGHT(REGEXP_REPLACE(adm.phone, '[^0-9]', '', 'g'), 10) = RIGHT(REGEXP_REPLACE(s.phone, '[^0-9]', '', 'g'), 10))
          ORDER BY (adm.admission_no = s.admission_no) DESC, adm.id DESC
          LIMIT 1
        ) a ON TRUE
        WHERE e.deleted_at IS NULL
          AND s.deleted_at IS NULL
          ${lifecycleFilter}
          AND (a.admission_no IS NULL OR (COALESCE(a.student_deleted, FALSE) = FALSE AND a.deleted_at IS NULL AND COALESCE(a.status, '') NOT IN ('Cancelled', 'Rejected')))
      `);

      for (const row of enrollmentsRes.rows) {
        await evaluateEnrollmentFeeNotifications(row, todayYmd);
      }

      // 3. Automated priority-based course follow-up emails (Hot=2d, Warm=4d, Cold=14d)
      await syncLeadPriorityCourseFollowUps(nowMs);

      // 4. Automated Demo Class 24h & 1h reminders
      await syncDemoClassReminders(nowMs);

      lastSyncAt = Date.now();
    } catch (err) {
      console.warn('Due & overdue notification sync warning:', err.message);
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

const LEAD_PRIORITY_COURSE_DELAY_DAYS = {
  hot: 2,
  warm: 4,
  cold: 14,
};

export function getLeadPriorityCourseDelayDays(priority) {
  const key = String(priority || '').trim().toLowerCase();
  return LEAD_PRIORITY_COURSE_DELAY_DAYS[key] || null;
}

/**
 * Compute default follow-up datetime (`YYYY-MM-DDT11:00`) from lead priority:
 * Hot = +2 days, Warm = +4 days, Cold = +14 days (using IST calendar date).
 */
export function getAutoFollowUpDateTime(priority = 'Warm', now = new Date()) {
  const days = getLeadPriorityCourseDelayDays(priority) ?? LEAD_PRIORITY_COURSE_DELAY_DAYS.warm;
  const todayYmd = getTodayISTDateStr(now);
  const [y, m, d] = todayYmd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.toISOString().slice(0, 10)}T11:00`;
}

export function evaluateLeadPriorityCourseEligibility(leadRow, nowMs = Date.now()) {
  if (!leadRow || leadRow.deleted_at || leadRow.converted_at) {
    return { eligible: false };
  }
  if (isTerminalLeadStatus(leadRow.lead_status)) {
    return { eligible: false };
  }
  if (!isDeliverableEmail(leadRow.email)) {
    return { eligible: false };
  }

  const normPriority = String(leadRow.priority || '').trim().toLowerCase();
  const delayDays = getLeadPriorityCourseDelayDays(normPriority);
  if (!delayDays) {
    return { eligible: false };
  }

  const anchorRaw = leadRow.priority_updated_at || leadRow.created_at || leadRow.created_date;
  if (!anchorRaw) {
    return { eligible: false };
  }
  const anchorMs = new Date(anchorRaw).getTime();
  if (Number.isNaN(anchorMs)) {
    return { eligible: false };
  }

  const requiredMs = delayDays * 24 * 60 * 60 * 1000;
  if (nowMs - anchorMs < requiredMs) {
    return { eligible: false };
  }

  const anchorDateYmd = toISTDateStr(anchorRaw) || 'unknown';
  const priorityLabel = normPriority.charAt(0).toUpperCase() + normPriority.slice(1);
  const eventKey = `lead_priority_course_mail:${leadRow.id}:${normPriority}:${anchorDateYmd}`;

  return {
    eligible: true,
    delayDays,
    normPriority,
    priorityLabel,
    anchorDateYmd,
    eventKey,
  };
}

export async function syncLeadPriorityCourseFollowUps(nowMs = Date.now()) {
  try {
    await ensureEmailTables().catch(() => false);
    const res = await pool.query(`
      SELECT
        l.*,
        crs.duration_weeks AS course_duration_weeks,
        crs.fee_amount AS course_fee_amount,
        crs.description AS course_description
      FROM leads l
      LEFT JOIN LATERAL (
        SELECT c.duration_weeks, c.fee_amount, c.description
        FROM courses c
        WHERE l.interested_course IS NOT NULL
          AND TRIM(l.interested_course) <> ''
          AND LOWER(TRIM(c.name)) = LOWER(TRIM(l.interested_course))
        ORDER BY c.id DESC
        LIMIT 1
      ) crs ON TRUE
      WHERE l.deleted_at IS NULL
        AND l.converted_at IS NULL
        AND l.email IS NOT NULL
        AND TRIM(l.email) <> ''
        AND LOWER(TRIM(COALESCE(l.priority, ''))) IN ('hot', 'warm', 'cold')
        AND LOWER(TRIM(COALESCE(l.lead_status, ''))) NOT IN (
          'converted', 'admitted', 'lead confirmed (admitted)', 'converted / lost', 'lost', 'closed', 'not interested', 'junk', 'dead'
        )
        AND NOT EXISTS (
          SELECT 1 FROM admissions a
          WHERE COALESCE(a.student_deleted, FALSE) = FALSE
            AND a.deleted_at IS NULL
            AND (
              (l.phone IS NOT NULL
                AND LENGTH(REGEXP_REPLACE(l.phone, '[^0-9]', '', 'g')) >= 10
                AND RIGHT(REGEXP_REPLACE(a.phone, '[^0-9]', '', 'g'), 10) = RIGHT(REGEXP_REPLACE(l.phone, '[^0-9]', '', 'g'), 10))
              OR (l.email IS NOT NULL AND LOWER(TRIM(a.email)) = LOWER(TRIM(l.email)))
            )
        )
    `);

    for (const lead of res.rows) {
      const eligibility = evaluateLeadPriorityCourseEligibility(lead, nowMs);
      if (!eligibility.eligible) continue;

      try {
        const mailRes = await sendLeadCourseReminderEmail({
          eventKey: eligibility.eventKey,
          toEmail: lead.email,
          leadName: lead.full_name || 'Student',
          priority: eligibility.priorityLabel,
          course: lead.interested_course || '',
          durationWeeks: lead.course_duration_weeks ?? null,
          feeAmount: lead.course_fee_amount ?? null,
          courseDescription: lead.course_description || '',
          counselor: lead.assigned_counsellor || '',
          leadId: lead.id,
        });

        if (mailRes?.sent) {
          await createNotification({
            type: 'lead',
            title: `${eligibility.priorityLabel} lead course email sent: ${lead.full_name || 'Lead'}`,
            description: `Automated ${eligibility.delayDays}-day follow-up email sent for ${lead.interested_course || 'applied course'}.`,
            category: 'Leads & Admissions',
            related_id: lead.id,
            entity_type: 'lead',
            event_key: `mail_notif:${eligibility.eventKey}`,
            metadata: {
              leadId: lead.id,
              priority: eligibility.priorityLabel,
              delayDays: eligibility.delayDays,
              course: lead.interested_course || null,
              messageId: mailRes.messageId || null,
            },
          });
          await ensureTimelineTables().catch(() => false);
          await pool
            .query(
              `INSERT INTO lead_timeline_messages (
                 lead_id, direction, channel, subject, message, category, urgency,
                 sender_name, sender_email, recipient_name, recipient_email, template_id,
                 email_delivered, delivery_provider, delivery_message_id
               )
               VALUES ($1, 'sent', 'Email', $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11, $12)`,
              [
                lead.id,
                `Course Follow-up Sent (${eligibility.priorityLabel})${lead.interested_course ? ` — ${lead.interested_course}` : ''}`.slice(0, 255),
                `Automated ${eligibility.delayDays}-day (${eligibility.priorityLabel}) course follow-up email sent to ${lead.full_name || 'Student'} (${lead.email})${
                  lead.interested_course ? ` regarding ${lead.interested_course}` : ''
                }.`,
                'Course Follow-up',
                eligibility.priorityLabel === 'Hot' ? 'Urgent' : eligibility.priorityLabel === 'Cold' ? 'Low' : 'Medium',
                process.env.BREVO_SENDER_NAME || 'EduPulse Admissions Desk',
                process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM_EMAIL || '',
                lead.full_name || '',
                lead.email,
                eligibility.eventKey,
                mailRes.provider || 'brevo',
                mailRes.messageId || null,
              ]
            )
            .catch(() => null);
        }
      } catch (mailErr) {
        console.warn(`Priority course follow-up email warning for lead ${lead.id}:`, mailErr.message);
      }
    }
  } catch (err) {
    console.warn('Priority course follow-up sync warning:', err.message);
  }
}

function parseDemoStartTimeHHMM(timeStr) {
  const raw = String(timeStr || '').trim();
  const m12 = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m12) {
    let hh = Number(m12[1]);
    const mm = Number(m12[2]);
    const ap = m12[3].toUpperCase();
    if (ap === 'PM' && hh < 12) hh += 12;
    if (ap === 'AM' && hh === 12) hh = 0;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  const m24 = raw.match(/^(\d{1,2}):(\d{2})/);
  if (m24) {
    return `${String(Number(m24[1])).padStart(2, '0')}:${m24[2]}`;
  }
  return '11:00';
}

export async function syncDemoClassReminders(nowMs = Date.now()) {
  try {
    await ensureDemoTables().catch(() => false);
    const res = await pool.query(`
      SELECT *
      FROM demo_classes
      WHERE demo_status IN ('Scheduled', 'Rescheduled')
        AND demo_date >= CURRENT_DATE - 1
        AND demo_date <= CURRENT_DATE + 2
        AND lead_email IS NOT NULL
        AND TRIM(lead_email) <> ''
    `);

    for (const demo of res.rows) {
      if (!isDeliverableEmail(demo.lead_email)) continue;
      const dateStr = toISTDateStr(demo.demo_date);
      if (!dateStr) continue;
      const hhmm = parseDemoStartTimeHHMM(demo.start_time || demo.demo_time);
      const demoMs = new Date(`${dateStr}T${hhmm}:00+05:30`).getTime();
      if (Number.isNaN(demoMs)) continue;

      const diffHours = (demoMs - nowMs) / (60 * 60 * 1000);
      if (diffHours <= 0) continue;

      let kind = null;
      let eventKey = null;
      if (diffHours <= 1.25) {
        kind = 'reminder_1h';
        eventKey = `demo_rem_1h:${demo.id}:${dateStr}:${hhmm}`;
      } else if (diffHours <= 24.5) {
        kind = 'reminder_24h';
        eventKey = `demo_rem_24h:${demo.id}:${dateStr}`;
      }
      if (!kind) continue;

      const mailRes = await sendDemoLifecycleEmail({
        kind,
        eventKey,
        toEmail: demo.lead_email,
        studentName: demo.lead_name,
        demoCode: demo.demo_code || `DEMO-${demo.id}`,
        course: demo.interested_course || '',
        demoTopic: demo.demo_topic || '',
        trainerName: demo.trainer_name || '',
        demoDate: dateStr,
        startTime: demo.demo_time || hhmm,
        endTime: demo.end_time || '',
        demoMode: demo.demo_mode || 'Online',
        meetingLocation: demo.meeting_location || '',
        classroom: demo.classroom || '',
        branch: demo.branch || '',
        instructions: demo.instructions || '',
        demoId: demo.id,
      }).catch(() => null);

      if (mailRes?.sent) {
        await pool
          .query(
            `INSERT INTO demo_activity_logs (demo_id, action_type, actor_name, actor_role, details)
             VALUES ($1, $2, 'System Automation', 'system', $3)`,
            [
              demo.id,
              kind,
              `Automatic ${kind === 'reminder_1h' ? '1-hour' : '24-hour'} Brevo reminder email sent to ${demo.lead_email}.`,
            ]
          )
          .catch(() => null);
      }
    }
  } catch (err) {
    console.warn('Demo reminder sync warning:', err.message);
  }
}

export async function notifyTrainerStudentDropped({
  enrollmentId = null,
  studentId = null,
  courseId = null,
  courseName = '',
  batchId = null,
  batchName = '',
  withdrawalReason = '',
  withdrawalDate = '',
}) {
  try {
    await ensureNotificationsTable();
    try {
      await pool.query('ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_user_id INTEGER');
    } catch {}

    const numericStudentId =
      studentId !== null && studentId !== undefined && Number.isFinite(Number(studentId))
        ? Number(studentId)
        : null;
    const numericCourseId =
      courseId !== null && courseId !== undefined && Number.isFinite(Number(courseId))
        ? Number(courseId)
        : null;
    const numericBatchId =
      batchId !== null && batchId !== undefined && Number.isFinite(Number(batchId))
        ? Number(batchId)
        : null;

    let studentName = 'A student';
    let studentIdCode = '';
    let admissionNo = '';
    let resolvedCourseName = String(courseName || '').trim();

    if (numericStudentId) {
      const stuRes = await withDbContext({ id: 0, role: 'director' }, (client) =>
        client.query(
          `SELECT id, first_name, last_name, student_id_code, admission_no, course
           FROM students
           WHERE id = $1
           LIMIT 1`,
          [numericStudentId]
        )
      );
      if (stuRes.rows[0]) {
        const s = stuRes.rows[0];
        const full = [s.first_name, s.last_name].filter(Boolean).join(' ').trim();
        if (full) studentName = full;
        studentIdCode = s.student_id_code || '';
        admissionNo = s.admission_no || '';
        if (!resolvedCourseName && s.course) {
          resolvedCourseName = String(s.course).trim();
        }
      }
    }

    let resolvedCourseId = numericCourseId;
    let resolvedTrainerId = null;
    let resolvedTrainerName = null;
    let resolvedBatchId = numericBatchId;
    let resolvedBatchName = String(batchName || '').trim();

    if (numericCourseId || resolvedCourseName) {
      const cRes = await pool.query(
        `SELECT id, name, trainer_id
         FROM courses
         WHERE ($1::int IS NOT NULL AND id = $1)
            OR ($2::text <> '' AND LOWER(TRIM(name)) = LOWER(TRIM($2)))
         ORDER BY (id = $1) DESC NULLS LAST
         LIMIT 1`,
        [numericCourseId, resolvedCourseName]
      );
      if (cRes.rows[0]) {
        resolvedCourseId = cRes.rows[0].id;
        resolvedCourseName = cRes.rows[0].name || resolvedCourseName;
        resolvedTrainerId = cRes.rows[0].trainer_id || null;
      }
    }

    if (numericBatchId || resolvedBatchName) {
      const bRes = await pool.query(
        `SELECT id, batch_name, course_id, trainer_id, instructor_name
         FROM batches
         WHERE ($1::int IS NOT NULL AND id = $1)
            OR ($2::text <> '' AND LOWER(TRIM(batch_name)) = LOWER(TRIM($2)))
         ORDER BY (id = $1) DESC NULLS LAST
         LIMIT 1`,
        [numericBatchId, resolvedBatchName]
      );
      if (bRes.rows[0]) {
        resolvedBatchId = bRes.rows[0].id;
        resolvedBatchName = bRes.rows[0].batch_name || resolvedBatchName;
        if (!resolvedCourseId && bRes.rows[0].course_id) {
          resolvedCourseId = bRes.rows[0].course_id;
          const c2Res = await pool.query('SELECT name, trainer_id FROM courses WHERE id = $1 LIMIT 1', [resolvedCourseId]);
          if (c2Res.rows[0]) {
            resolvedCourseName = resolvedCourseName || c2Res.rows[0].name;
            if (!resolvedTrainerId) resolvedTrainerId = c2Res.rows[0].trainer_id || null;
          }
        }
        if (!resolvedTrainerId && bRes.rows[0].trainer_id) {
          resolvedTrainerId = bRes.rows[0].trainer_id;
        }
        if (!resolvedTrainerName && bRes.rows[0].instructor_name) {
          resolvedTrainerName = bRes.rows[0].instructor_name;
        }
      }
    }

    if (!resolvedTrainerId && !resolvedTrainerName && resolvedCourseName) {
      const tRes = await pool.query('SELECT id, name, assigned_courses FROM trainers ORDER BY id ASC');
      const matchedTrainer = (tRes.rows || []).find(
        (t) =>
          Array.isArray(t.assigned_courses) &&
          t.assigned_courses.some((c) => String(c || '').trim().toLowerCase() === resolvedCourseName.toLowerCase())
      );
      if (matchedTrainer) {
        resolvedTrainerId = matchedTrainer.id;
        resolvedTrainerName = matchedTrainer.name;
      }
    }

    if (!resolvedTrainerId && !resolvedTrainerName) return;

    let trainerEmail = null;
    let trainerName = resolvedTrainerName || 'Trainer';
    if (resolvedTrainerId) {
      const trRes = await pool.query('SELECT name, email FROM trainers WHERE id = $1 LIMIT 1', [resolvedTrainerId]);
      if (trRes.rows[0]) {
        trainerEmail = trRes.rows[0].email ? String(trRes.rows[0].email).trim() : null;
        trainerName = trRes.rows[0].name || trainerName;
      }
    }

    let matchedUsersRes = { rows: [] };
    if (resolvedTrainerId) {
      matchedUsersRes = await withDbContext({ id: 0, role: 'director' }, (client) =>
        client.query(
          `SELECT id, name, email
           FROM crm_users
           WHERE LOWER(role) = 'trainer' AND trainer_id = $1
           ORDER BY id DESC`,
          [resolvedTrainerId]
        )
      );
    }
    if (matchedUsersRes.rows.length === 0) {
      matchedUsersRes = await withDbContext({ id: 0, role: 'director' }, (client) =>
        client.query(
          `SELECT id, name, email
           FROM crm_users
           WHERE LOWER(role) = 'trainer'
             AND (
               ($1::text IS NOT NULL AND LOWER(email) = LOWER($1))
               OR ($2::text IS NOT NULL AND (
                 LOWER(name) = LOWER($2)
                 OR LOWER(name) LIKE LOWER($2 || ' %')
                 OR LOWER(SPLIT_PART(name, ' ', 1)) = LOWER($2)
               ))
             )
           ORDER BY id DESC`,
          [trainerEmail || null, trainerName || null]
        )
      );
    }

    const targetIds = matchedUsersRes.rows.map((u) => u.id);
    if (targetIds.length === 0) return;

    const displayCourse = resolvedCourseName || 'the course';
    const cleanReason = String(withdrawalReason || '').trim();
    const description = `${studentName} has dropped out of ${displayCourse}${
      resolvedBatchName ? ` • Batch: ${resolvedBatchName}` : ''
    }${cleanReason ? ` (${cleanReason})` : ''}`;

    const metadata = {
      enrollmentId: enrollmentId || null,
      studentId: numericStudentId,
      studentIdCode,
      studentName,
      courseId: resolvedCourseId || null,
      courseName: resolvedCourseName || '',
      batchId: resolvedBatchId || null,
      batchName: resolvedBatchName || '',
      admissionNo,
      withdrawalReason: cleanReason,
      withdrawalDate: withdrawalDate || '',
    };

    for (const targetUserId of targetIds) {
      const eventKey = `student_dropped:${enrollmentId || numericStudentId || studentName}:course:${
        resolvedCourseId || displayCourse.toLowerCase()
      }:trainer:${targetUserId}`;
      await pool.query(
        `INSERT INTO notifications (type, title, description, category, related_id, entity_type, event_key, metadata, target_user_id)
         VALUES ('student_dropped', $1, $2, 'Classes/Students', $3, 'student', $4, $5::jsonb, $6)
         ON CONFLICT (event_key) WHERE event_key IS NOT NULL DO NOTHING`,
        [
          `Student Dropped Out: ${studentName}`,
          description,
          numericStudentId,
          eventKey,
          JSON.stringify(metadata),
          targetUserId,
        ]
      );
    }
  } catch (err) {
    console.warn('Student dropped trainer notification warning:', err.message);
  }
}

export async function checkAndNotifyTrainerBatchFull({ batchId = null, batchName = '' }) {
  const numericBatchId =
    batchId !== null && batchId !== undefined && Number.isFinite(Number(batchId)) ? Number(batchId) : null;
  const cleanBatchName = String(batchName || '').trim();
  if (!numericBatchId && !cleanBatchName) return;

  try {
    await ensureNotificationsTable();
    try {
      await pool.query('ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_user_id INTEGER');
    } catch {}

    const bRes = await pool.query(
      `SELECT b.id, b.batch_name, b.batch_code, b.course_id, b.trainer_id, b.instructor_name,
              b.max_capacity, b.current_enrolled,
              c.name AS course_name, c.trainer_id AS course_trainer_id
       FROM batches b
       LEFT JOIN courses c ON b.course_id = c.id
       WHERE ($1::int IS NOT NULL AND b.id = $1)
          OR ($2::text <> '' AND LOWER(TRIM(b.batch_name)) = LOWER(TRIM($2)))
       ORDER BY (b.id = $1) DESC NULLS LAST
       LIMIT 1`,
      [numericBatchId, cleanBatchName]
    );
    const batch = bRes.rows[0];
    if (!batch) return;

    const maxCapacity = Number(batch.max_capacity || 0);
    if (!Number.isFinite(maxCapacity) || maxCapacity <= 0) return;

    const colCheck = await pool.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'enrollments' AND column_name = 'lifecycle_status'
       LIMIT 1`
    );
    const hasLifecycle = colCheck.rows.length > 0;

    const countSql = hasLifecycle
      ? `SELECT COUNT(*)::int AS cnt
         FROM enrollments e
         WHERE e.batch_id = $1
           AND e.deleted_at IS NULL
           AND COALESCE(e.lifecycle_status, 'Active') IN ('Active', 'On Hold')`
      : `SELECT COUNT(*)::int AS cnt
         FROM enrollments e
         WHERE e.batch_id = $1
           AND e.deleted_at IS NULL`;
    const countRes = await pool.query(countSql, [batch.id]);
    const enrolledCount = Number(countRes.rows[0]?.cnt ?? batch.current_enrolled ?? 0);

    if (enrolledCount < maxCapacity) return;

    const resolvedTrainerId = batch.trainer_id || batch.course_trainer_id || null;
    const resolvedTrainerName = batch.instructor_name || null;
    if (!resolvedTrainerId && !resolvedTrainerName) return;

    let trainerEmail = null;
    let trainerName = resolvedTrainerName || 'Trainer';
    if (resolvedTrainerId) {
      const trRes = await pool.query('SELECT name, email FROM trainers WHERE id = $1 LIMIT 1', [resolvedTrainerId]);
      if (trRes.rows[0]) {
        trainerEmail = trRes.rows[0].email ? String(trRes.rows[0].email).trim() : null;
        trainerName = trRes.rows[0].name || trainerName;
      }
    }

    let matchedUsersRes = { rows: [] };
    if (resolvedTrainerId) {
      matchedUsersRes = await withDbContext({ id: 0, role: 'director' }, (client) =>
        client.query(
          `SELECT id, name, email
           FROM crm_users
           WHERE LOWER(role) = 'trainer' AND trainer_id = $1
           ORDER BY id DESC`,
          [resolvedTrainerId]
        )
      );
    }
    if (matchedUsersRes.rows.length === 0) {
      matchedUsersRes = await withDbContext({ id: 0, role: 'director' }, (client) =>
        client.query(
          `SELECT id, name, email
           FROM crm_users
           WHERE LOWER(role) = 'trainer'
             AND (
               ($1::text IS NOT NULL AND LOWER(email) = LOWER($1))
               OR ($2::text IS NOT NULL AND (
                 LOWER(name) = LOWER($2)
                 OR LOWER(name) LIKE LOWER($2 || ' %')
                 OR LOWER(SPLIT_PART(name, ' ', 1)) = LOWER($2)
               ))
             )
           ORDER BY id DESC`,
          [trainerEmail || null, trainerName || null]
        )
      );
    }

    const targetIds = matchedUsersRes.rows.map((u) => u.id);
    const emailRecipients = new Set();
    if (trainerEmail && isDeliverableEmail(trainerEmail)) emailRecipients.add(trainerEmail);
    for (const u of matchedUsersRes.rows) {
      if (u.email && isDeliverableEmail(u.email)) emailRecipients.add(String(u.email).trim());
    }

    const courseName = batch.course_name || '';
    const title = `Batch Seats Full: ${batch.batch_name}`;
    const description = `All ${maxCapacity} seats in batch ${batch.batch_name}${
      courseName ? ` (${courseName})` : ''
    } are now filled (${enrolledCount}/${maxCapacity}).`;
    const metadata = {
      batchId: batch.id,
      batchCode: batch.batch_code || '',
      batchName: batch.batch_name,
      courseName,
      enrolledCount,
      maxCapacity,
    };

    for (const targetUserId of targetIds) {
      const eventKey = `batch_full:${batch.id}:cap:${maxCapacity}:trainer:${targetUserId}`;
      await pool.query(
        `INSERT INTO notifications (type, title, description, category, related_id, entity_type, event_key, metadata, target_user_id)
         VALUES ('batch_full', $1, $2, 'Batches', $3, 'batch', $4, $5::jsonb, $6)
         ON CONFLICT (event_key) WHERE event_key IS NOT NULL DO NOTHING`,
        [title, description, batch.id, eventKey, JSON.stringify(metadata), targetUserId]
      );
    }

    for (const recipientEmail of emailRecipients) {
      const emailEventKey = `batch_full:${batch.id}:cap:${maxCapacity}:${recipientEmail.toLowerCase()}`;
      const alreadySent = await hasSentEmailForEvent(emailEventKey).catch(() => false);
      if (alreadySent) continue;
      await sendBatchFullTrainerEmail({
        toEmail: recipientEmail,
        trainerName,
        batchName: batch.batch_name,
        batchCode: batch.batch_code || '',
        course: courseName,
        enrolledCount,
        maxCapacity,
        batchId: batch.id,
        eventKey: emailEventKey,
      }).catch((emailErr) => console.warn('Batch full trainer email warning:', emailErr.message));
    }
  } catch (err) {
    console.warn('Batch full trainer notification warning:', err.message);
  }
}

/**
 * Create an in-app notification targeted exclusively to a specific student.
 */
export async function notifyStudent({
  studentId = null,
  userId = null,
  type,
  title,
  description = '',
  category = 'student',
  related_id = null,
  entity_type = null,
  event_key = null,
  metadata = {},
}) {
  try {
    if (!studentId && !userId) return null;
    await ensureNotificationsTable();
    await pool.query('ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_user_id INTEGER').catch(() => null);

    let resolvedUserId = userId ? Number(userId) : null;
    let resolvedStudentId = studentId ? Number(studentId) : null;

    if (!resolvedUserId && resolvedStudentId) {
      const uRes = await pool.query(
        `SELECT id FROM crm_users WHERE student_id = $1 AND role = 'student' LIMIT 1`,
        [resolvedStudentId]
      );
      if (uRes.rows[0]) {
        resolvedUserId = uRes.rows[0].id;
      } else {
        const sRes = await pool.query(`SELECT email FROM students WHERE id = $1 LIMIT 1`, [resolvedStudentId]);
        const em = String(sRes.rows[0]?.email || '').trim().toLowerCase();
        if (em) {
          const uByEmail = await pool.query(
            `SELECT id FROM crm_users WHERE LOWER(email) = $1 AND role = 'student' LIMIT 1`,
            [em]
          );
          if (uByEmail.rows[0]) resolvedUserId = uByEmail.rows[0].id;
        }
      }
    }

    if (!resolvedStudentId && resolvedUserId) {
      const uRes = await pool.query(`SELECT student_id FROM crm_users WHERE id = $1 LIMIT 1`, [resolvedUserId]);
      if (uRes.rows[0]?.student_id) resolvedStudentId = Number(uRes.rows[0].student_id);
    }

    const numericRelatedId =
      related_id !== null && related_id !== undefined && Number.isFinite(Number(related_id))
        ? Number(related_id)
        : null;

    const mergedMeta = {
      ...(metadata && typeof metadata === 'object' ? metadata : {}),
      targetRole: 'student',
      ...(resolvedStudentId ? { studentId: String(resolvedStudentId) } : {}),
    };

    if (event_key) {
      const { rows } = await pool.query(
        `INSERT INTO notifications
           (target_user_id, type, title, description, category, related_id, entity_type, event_key, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         ON CONFLICT (event_key) WHERE event_key IS NOT NULL DO NOTHING
         RETURNING *`,
        [
          resolvedUserId,
          type,
          title,
          description,
          category,
          numericRelatedId,
          entity_type,
          String(event_key),
          JSON.stringify(mergedMeta),
        ]
      );
      return rows[0] || null;
    }

    const { rows } = await pool.query(
      `INSERT INTO notifications
         (target_user_id, type, title, description, category, related_id, entity_type, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING *`,
      [
        resolvedUserId,
        type,
        title,
        description,
        category,
        numericRelatedId,
        entity_type,
        JSON.stringify(mergedMeta),
      ]
    );
    return rows[0] || null;
  } catch (err) {
    console.warn('notifyStudent warning:', err.message);
    return null;
  }
}

/**
 * Notify all enrolled/active students in a batch.
 */
export async function notifyBatchStudents({
  batchId = null,
  batchName = null,
  type,
  title,
  description = '',
  category = 'student',
  related_id = null,
  entity_type = null,
  eventKeyPrefix = null,
  metadata = {},
}) {
  try {
    if (!batchId && !batchName) return 0;
    const studentIds = new Set();

    if (batchId) {
      const enrRes = await pool.query(
        `SELECT DISTINCT student_id FROM enrollments
         WHERE batch_id = $1 AND COALESCE(lifecycle_status, 'Active') IN ('Active', 'Completed')`,
        [batchId]
      );
      for (const r of enrRes.rows) {
        if (r.student_id) studentIds.add(Number(r.student_id));
      }
    }

    if (batchName) {
      const admRes = await pool.query(
        `SELECT DISTINCT s.id AS student_id
         FROM admissions a
         JOIN students s ON (s.admission_no = a.admission_no OR (s.phone IS NOT NULL AND s.phone <> '' AND s.phone = a.phone))
         WHERE s.deleted_at IS NULL AND LOWER(TRIM(COALESCE(a.batch, ''))) = LOWER(TRIM($1))`,
        [batchName]
      );
      for (const r of admRes.rows) {
        if (r.student_id) studentIds.add(Number(r.student_id));
      }
    }

    let count = 0;
    for (const sid of studentIds) {
      const eventKey = eventKeyPrefix ? `${eventKeyPrefix}:stu:${sid}` : null;
      const created = await notifyStudent({
        studentId: sid,
        type,
        title,
        description,
        category,
        related_id: related_id ?? batchId,
        entity_type: entity_type ?? 'batch',
        event_key: eventKey,
        metadata: { ...metadata, batchId, batchName },
      });
      if (created) count += 1;
    }
    return count;
  } catch (err) {
    console.warn('notifyBatchStudents warning:', err.message);
    return 0;
  }
}

/**
 * Broadcast an institute announcement to all active students.
 */
export async function notifyAllActiveStudents({
  title,
  description,
  announcementId = null,
  eventKeyPrefix = null,
  metadata = {},
}) {
  try {
    const { rows } = await pool.query(
      `SELECT id FROM students WHERE deleted_at IS NULL AND COALESCE(enrollment_status, 'Active') <> 'Dropped'`
    );
    let count = 0;
    for (const row of rows) {
      const eventKey = eventKeyPrefix ? `${eventKeyPrefix}:stu:${row.id}` : null;
      const created = await notifyStudent({
        studentId: row.id,
        type: 'announcement',
        title,
        description,
        category: 'announcement',
        related_id: announcementId,
        entity_type: 'announcement',
        event_key: eventKey,
        metadata,
      });
      if (created) count += 1;
    }
    return count;
  } catch (err) {
    console.warn('notifyAllActiveStudents warning:', err.message);
    return 0;
  }
}

/**
 * Sync upcoming fee deadlines (within 7 days) & overdue alerts for a specific student.
 */
export async function syncStudentFeeNotifications({ studentId, userId }) {
  try {
    if (!studentId) return;
    const todayStr = getTodayISTDateStr();
    const stuInfoRes = await pool.query(
      `SELECT id, admission_no, phone FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [studentId]
    );
    const stuInfo = stuInfoRes.rows[0];
    if (!stuInfo) return;

    const { rows: admRows } = await pool.query(
      `SELECT id, student_name, course, admission_date, total_course_fee AS total_fees,
              admission_fee_paid AS paid_fees, fee_due AS due_fees
       FROM admissions
       WHERE COALESCE(fee_due, 0) > 0
         AND (
           ($1 <> '' AND admission_no = $1)
           OR ($2 <> '' AND phone = $2)
         )`,
      [stuInfo.admission_no || '', stuInfo.phone || '']
    );

    for (const adm of admRows) {
      const dueInfo = computeNextInstallmentDueInfo(adm);
      const dueDate = dueInfo?.nextDueDate || (adm.next_due_date ? toISTDateStr(adm.next_due_date) : null);
      if (!dueDate) continue;

      const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
      const dueMs = new Date(`${dueDate}T00:00:00Z`).getTime();
      const diffDays = Math.round((dueMs - todayMs) / 86400000);
      const dueAmt = Number(adm.due_fees || 0).toLocaleString('en-IN');

      if (diffDays < 0) {
        await notifyStudent({
          studentId,
          userId,
          type: 'overdue',
          title: `Fee Payment Overdue: ${adm.course || 'Course'}`,
          description: `Your pending fee balance of ₹${dueAmt} was due on ${dueDate}. Please clear it at the earliest.`,
          category: 'fees',
          related_id: adm.id,
          entity_type: 'fee',
          event_key: `stu_fee_overdue:${studentId}:${adm.id}:${dueDate}`,
          metadata: { dueDate, dueAmount: Number(adm.due_fees || 0), course: adm.course },
        });
      } else if (diffDays <= 7) {
        await notifyStudent({
          studentId,
          userId,
          type: 'fee_due',
          title: `Upcoming Fee Deadline: ${adm.course || 'Course'}`,
          description: `Your next fee installment (pending balance ₹${dueAmt}) is due on ${dueDate}${diffDays === 0 ? ' (Today)' : ` (in ${diffDays} day${diffDays === 1 ? '' : 's'})`}.`,
          category: 'fees',
          related_id: adm.id,
          entity_type: 'fee',
          event_key: `stu_fee_due:${studentId}:${adm.id}:${dueDate}`,
          metadata: { dueDate, dueAmount: Number(adm.due_fees || 0), course: adm.course },
        });
      }
    }
  } catch (err) {
    console.warn('syncStudentFeeNotifications warning:', err.message);
  }
}

import { recordAudit } from '../utils/audit.js';

export const VALID_LIFECYCLE_STATUSES = ['Active', 'On Hold', 'Dropped', 'Transferred', 'Completed'];
export const SEAT_OCCUPYING_STATUSES = ['Active', 'On Hold'];
export const WITHDRAWAL_REASONS = [
  'Financial Constraints',
  'Schedule / Timing Conflict',
  'Relocation / Personal Reasons',
  'Health / Medical Emergency',
  'Course Content Mismatch',
  'Job / Placement Secured',
  'Other',
];

export class AppError extends Error {
  constructor(status, message, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Recompute batch current_enrolled from actual seat-occupying enrollments
 * rather than blindly incrementing or decrementing counters.
 */
export async function syncBatchEnrolledCount(client, batchId) {
  if (!batchId) return null;
  const res = await client.query(
    `UPDATE batches b
     SET current_enrolled = (
       SELECT COUNT(*)::int
       FROM enrollments e
       WHERE e.batch_id = b.id
         AND e.deleted_at IS NULL
         AND COALESCE(e.lifecycle_status, 'Active') = ANY($2::text[])
     )
     WHERE b.id = $1
     RETURNING id, batch_name, current_enrolled, max_capacity`,
    [batchId, SEAT_OCCUPYING_STATUSES]
  );
  return res.rows[0] || null;
}

function generateReferenceNo(prefix, enrollmentId) {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${enrollmentId}-${Date.now()}-${rand}`;
}

/**
 * Append an immutable ADJUSTMENT ledger entry (e.g. cancelled outstanding due on dropout).
 * Preserves fee_payments, total_fee, and paid_fee untouched.
 */
export async function insertFinancialAdjustment(client, {
  enrollmentId,
  studentId,
  entryType = 'ADJUSTMENT',
  amount,
  previousDue,
  adjustedDue,
  referenceNo = null,
  idempotencyKey = null,
  reason = null,
  notes = null,
  actor = null,
}) {
  if (idempotencyKey) {
    const existing = await client.query(
      `SELECT * FROM enrollment_financial_adjustments WHERE idempotency_key = $1 LIMIT 1`,
      [idempotencyKey]
    );
    if (existing.rows.length > 0) {
      return { record: existing.rows[0], deduplicated: true };
    }
  }

  const refNo = referenceNo || generateReferenceNo('ADJ', enrollmentId);
  const res = await client.query(
    `INSERT INTO enrollment_financial_adjustments
       (enrollment_id, student_id, entry_type, amount, previous_due, adjusted_due,
        payment_mode, reference_no, idempotency_key, reason, notes, created_by, created_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9, $10, $11, $12)
     RETURNING *`,
    [
      enrollmentId,
      studentId ?? null,
      entryType,
      Number(amount),
      Number(previousDue),
      Number(adjustedDue),
      refNo,
      idempotencyKey,
      reason,
      notes,
      actor?.id ?? null,
      actor?.name || actor?.email || null,
    ]
  );
  return { record: res.rows[0], deduplicated: false };
}

/**
 * Direct Course Dropout by Director (no separate approval workflow, no refunds/waivers):
 * - Sets lifecycle_status = 'Dropped'
 * - Preserves total_fee, paid_fee, and all fee_payments records
 * - Cancels remaining outstanding due_fee to 0 and records an immutable ADJUSTMENT audit entry
 * - Releases the batch seat by recomputing batches.current_enrolled
 * - Logs audit_logs entry
 */
export async function dropEnrollment(client, {
  enrollmentId,
  actor,
  withdrawalDate,
  withdrawalReason,
  withdrawalRemarks = '',
  idempotencyKey = null,
  req = null,
}) {
  if (!actor || actor.role !== 'director') {
    throw new AppError(403, 'Only Director can drop a student enrollment.', 'FORBIDDEN');
  }

  const res = await client.query(
    `SELECT * FROM enrollments WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [enrollmentId]
  );
  const enrollment = res.rows[0];
  if (!enrollment) {
    throw new AppError(404, 'Enrollment not found.');
  }

  if (enrollment.lifecycle_status === 'Dropped') {
    throw new AppError(409, 'This enrollment has already been dropped.', 'DUPLICATE_WITHDRAWAL');
  }

  const reqDate = withdrawalDate || new Date().toISOString().slice(0, 10);
  const reasonText = String(withdrawalReason || '').trim();
  const remarksText = withdrawalRemarks ? String(withdrawalRemarks).trim() : null;
  const previousDue = Math.max(0, Number(enrollment.due_fee || 0));
  const paidFee = Number(enrollment.paid_fee || 0);
  const totalFee = Number(enrollment.total_fee || 0);

  const updatedRes = await client.query(
    `UPDATE enrollments
     SET lifecycle_status = 'Dropped',
         withdrawal_date = $2,
         withdrawal_reason = $3,
         withdrawal_remarks = $4,
         withdrawal_approval_status = NULL,
         withdrawal_requested_by = $5,
         withdrawal_requested_at = NOW(),
         withdrawal_approved_by = $5,
         withdrawal_approved_at = NOW(),
         policy_adjusted_due = 0.00,
         due_fee = 0.00
     WHERE id = $1
     RETURNING *`,
    [enrollmentId, reqDate, reasonText, remarksText, actor.id ?? null]
  );

  const ledgerEntries = [];
  if (previousDue > 0) {
    const baseKey = idempotencyKey || `dropout-cancel-${enrollmentId}`;
    const { record } = await insertFinancialAdjustment(client, {
      enrollmentId,
      studentId: enrollment.student_id,
      entryType: 'ADJUSTMENT',
      amount: previousDue,
      previousDue,
      adjustedDue: 0,
      idempotencyKey: baseKey,
      reason: `Cancelled Outstanding Balance on Course Dropout (${reasonText})`,
      notes: remarksText,
      actor,
    });
    ledgerEntries.push(record);
  }

  const batchSummary = await syncBatchEnrolledCount(client, enrollment.batch_id);

  await recordAudit(client, {
    actor,
    action: 'enrollment_dropped',
    entityType: 'enrollment',
    entityId: enrollmentId,
    changes: {
      studentId: enrollment.student_id,
      courseId: enrollment.course_id,
      previousLifecycleStatus: enrollment.lifecycle_status,
      newLifecycleStatus: 'Dropped',
      withdrawalDate: reqDate,
      withdrawalReason: reasonText,
      withdrawalRemarks: remarksText,
      originalCourseFee: totalFee,
      paidFeeRetained: paidFee,
      cancelledOutstandingDue: previousDue,
      adjustedDue: 0,
      batchId: enrollment.batch_id,
      batchCurrentEnrolled: batchSummary?.current_enrolled ?? null,
    },
    req,
  });

  return {
    enrollment: updatedRes.rows[0],
    ledgerEntries,
    batch: batchSummary,
    summary: {
      originalCourseFee: totalFee,
      paidFeeRetained: paidFee,
      cancelledDue: previousDue,
      adjustedDue: 0,
    },
  };
}

/**
 * Update enrollment lifecycle status (Active, On Hold, Transferred, Completed).
 * Dropped must go through dropEnrollment().
 */
export async function updateEnrollmentLifecycleStatus(client, {
  enrollmentId,
  actor,
  lifecycleStatus,
  newBatchId = null,
  notes = '',
  req = null,
}) {
  if (!actor || actor.role !== 'director') {
    throw new AppError(403, 'Only Director can update enrollment lifecycle status.', 'FORBIDDEN');
  }
  if (!VALID_LIFECYCLE_STATUSES.includes(lifecycleStatus)) {
    throw new AppError(400, `Invalid lifecycle status '${lifecycleStatus}'.`);
  }
  if (lifecycleStatus === 'Dropped') {
    throw new AppError(400, 'Use the Drop Course endpoint to mark an enrollment as Dropped.');
  }

  const res = await client.query(
    `SELECT * FROM enrollments WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [enrollmentId]
  );
  const enrollment = res.rows[0];
  if (!enrollment) {
    throw new AppError(404, 'Enrollment not found.');
  }

  const oldBatchId = enrollment.batch_id;
  const targetBatchId = newBatchId != null ? Number(newBatchId) : oldBatchId;

  const updRes = await client.query(
    `UPDATE enrollments
     SET lifecycle_status = $2,
         batch_id = $3
     WHERE id = $1
     RETURNING *`,
    [enrollmentId, lifecycleStatus, targetBatchId]
  );

  const affectedBatches = [];
  if (oldBatchId) {
    const b1 = await syncBatchEnrolledCount(client, oldBatchId);
    if (b1) affectedBatches.push(b1);
  }
  if (targetBatchId && targetBatchId !== oldBatchId) {
    const b2 = await syncBatchEnrolledCount(client, targetBatchId);
    if (b2) affectedBatches.push(b2);
  }

  await recordAudit(client, {
    actor,
    action: 'enrollment_lifecycle_updated',
    entityType: 'enrollment',
    entityId: enrollmentId,
    changes: {
      studentId: enrollment.student_id,
      previousLifecycleStatus: enrollment.lifecycle_status,
      newLifecycleStatus: lifecycleStatus,
      previousBatchId: oldBatchId,
      newBatchId: targetBatchId,
      notes: notes || null,
    },
    req,
  });

  return {
    enrollment: updRes.rows[0],
    batches: affectedBatches,
  };
}

/**
 * Build unified chronological Student Activity Timeline from existing records + audit_logs.
 */
export async function getStudentActivityTimeline(client, studentId) {
  const studentRes = await client.query(
    `SELECT id, student_id_code, first_name, last_name, admission_no, created_at
     FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [studentId]
  );
  const student = studentRes.rows[0];
  if (!student) {
    throw new AppError(404, 'Student not found.');
  }

  const enrollmentsRes = await client.query(
    `SELECT e.*, c.name AS course_name, b.batch_name
     FROM enrollments e
     LEFT JOIN courses c ON c.id = e.course_id
     LEFT JOIN batches b ON b.id = e.batch_id
     WHERE e.student_id = $1 AND e.deleted_at IS NULL
     ORDER BY e.id ASC`,
    [studentId]
  );

  const enrollmentIds = enrollmentsRes.rows.map((e) => e.id);
  const admissionIds = enrollmentsRes.rows.map((e) => e.admission_id).filter(Boolean);

  const [admissionsRes, paymentsRes, adjustmentsRes, auditRes] = await Promise.all([
    client.query(
      `SELECT id, admission_no, course, batch, admission_date, counselor, created_at
       FROM admissions
       WHERE id = ANY($1::int[]) OR ($2::text IS NOT NULL AND admission_no = $2)`,
      [admissionIds.length ? admissionIds : [-1], student.admission_no || null]
    ),
    enrollmentIds.length
      ? client.query(
          `SELECT f.id, f.enrollment_id, f.receipt_no,
                  COALESCE((to_jsonb(f)->>'fees_paid')::numeric, (to_jsonb(f)->>'amount')::numeric, 0) AS fees_paid,
                  f.payment_mode, f.payment_date, f.received_by, f.entry_type, f.notes
           FROM fee_payments f WHERE f.enrollment_id = ANY($1::int[]) ORDER BY f.payment_date ASC`,
          [enrollmentIds]
        )
      : Promise.resolve({ rows: [] }),
    enrollmentIds.length
      ? client.query(
          `SELECT * FROM enrollment_financial_adjustments WHERE enrollment_id = ANY($1::int[]) ORDER BY created_at ASC`,
          [enrollmentIds]
        )
      : Promise.resolve({ rows: [] }),
    client.query(
      `SELECT id, actor_email, actor_role, action, entity_type, entity_id, changes, created_at
       FROM audit_logs
       WHERE (entity_type = 'student' AND entity_id = $1)
          OR (entity_type = 'enrollment' AND entity_id = ANY($2::text[]))
          OR (entity_type = 'admission' AND entity_id = ANY($3::text[]))
       ORDER BY created_at ASC`,
      [
        String(studentId),
        enrollmentIds.map(String),
        admissionIds.map(String),
      ]
    ),
  ]);

  const events = [];

  for (const adm of admissionsRes.rows) {
    events.push({
      id: `adm-${adm.id}`,
      type: 'ADMISSION_CREATED',
      title: `Admission Created (${adm.admission_no})`,
      description: `Admitted for ${adm.course}${adm.batch ? ` — ${adm.batch}` : ''}`,
      timestamp: adm.created_at || adm.admission_date,
      actor: adm.counselor || 'Admissions Desk',
    });
  }

  for (const enr of enrollmentsRes.rows) {
    events.push({
      id: `enr-${enr.id}`,
      type: 'COURSE_ENROLLED',
      title: `Enrolled in ${enr.course_name || student.admission_no || 'Course'}`,
      description: enr.batch_name ? `Assigned to batch: ${enr.batch_name}` : 'Enrollment recorded',
      timestamp: enr.enrollment_date || student.created_at,
      actor: 'System',
    });
  }

  for (const pay of paymentsRes.rows) {
    events.push({
      id: `pay-${pay.id}`,
      type: 'PAYMENT_RECEIVED',
      title: `Payment Received (${pay.receipt_no})`,
      description: `₹${Number(pay.fees_paid || 0).toLocaleString('en-IN')} via ${pay.payment_mode}`,
      timestamp: pay.payment_date,
      actor: pay.received_by || 'Accounts Desk',
    });
  }

  for (const adj of adjustmentsRes.rows) {
    events.push({
      id: `adj-${adj.id}`,
      type: 'DUE_CANCELLED_ON_DROPOUT',
      title: `Outstanding Balance Cancelled (${adj.reference_no || `#${adj.id}`})`,
      description: `Cancelled ₹${Number(adj.amount || 0).toLocaleString('en-IN')} due${adj.reason ? ` — ${adj.reason}` : ''}`,
      timestamp: adj.created_at,
      actor: adj.created_by_name || 'Director',
    });
  }

  for (const log of auditRes.rows) {
    events.push({
      id: `audit-${log.id}`,
      type: log.action.toUpperCase(),
      title: log.action.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: log.changes ? JSON.stringify(log.changes) : '',
      timestamp: log.created_at,
      actor: log.actor_email || log.actor_role || 'System',
    });
  }

  events.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));

  return {
    student,
    enrollments: enrollmentsRes.rows,
    timeline: events,
  };
}

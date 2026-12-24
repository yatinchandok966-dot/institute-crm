import express from 'express';
import { z } from 'zod';
import { withDbContext } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { getStudentActivityTimeline } from '../services/enrollmentService.js';
import { ensureStudentAuthTables } from '../utils/studentAuthTables.js';
import {
  computeNextInstallmentDueInfo,
  addMonthsToYMD,
  toISTDateStr,
  getTodayISTDateStr,
  createNotification,
} from '../notificationHelper.js';
import { ensureCertificationTables } from '../utils/certificationTables.js';
import {
  ensureStudentRequestTables,
  STUDENT_REQUEST_CATEGORIES,
} from '../utils/studentRequestTables.js';
import {
  sendCertificateRequestAdminEmail,
  sendStudentRequestAdminEmail,
} from '../services/emailService.js';
import {
  formatDateOnly,
  addDaysToYMD,
  isWorkingDayYMD,
  getWeekBoundsYMD,
  parseTimeSlotMinutes,
} from '../utils/scheduleTables.js';

const router = express.Router();

router.use(requireRole('student'));

async function resolveStudentDbId(user) {
  if (!user) return null;
  if (user.student_id != null && Number.isInteger(Number(user.student_id)) && Number(user.student_id) > 0) {
    return Number(user.student_id);
  }
  const cleanEmail = String(user.email || '').trim().toLowerCase();
  if (!cleanEmail) return null;

  return withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
    const res = await client.query(
      `SELECT id FROM students WHERE LOWER(TRIM(email)) = $1 AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`,
      [cleanEmail]
    );
    return res.rows[0]?.id ? Number(res.rows[0].id) : null;
  });
}

async function fetchStudentProfilePayload(studentDbId, user) {
  await ensureStudentAuthTables();

  return withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
    const stuRes = await client.query(
      `SELECT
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
       LEFT JOIN enrollments e ON s.id = e.student_id AND e.deleted_at IS NULL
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
       WHERE s.id = $1
       LIMIT 1`,
      [studentDbId]
    );

    const row = stuRes.rows[0];
    if (!row) return null;

    const [accRes, timelineData] = await Promise.all([
      client
        .query(
          `SELECT id, email, name, role, is_active, activated_at, created_at
           FROM crm_users
           WHERE id = $1
           LIMIT 1`,
          [user.id]
        )
        .catch(() => ({ rows: [] })),
      getStudentActivityTimeline(client, studentDbId).catch(() => ({
        enrollments: [],
        payments: [],
        timeline: [],
      })),
    ]);

    const acc = accRes.rows[0] || null;
    const isDropped = (row.status || 'Active') === 'Dropped';
    const feeTotal = Number(row.feeTotal || 0);
    const feePaid = Number(row.feePaid || 0);
    const feeDue = isDropped ? 0 : Number(row.feeDue ?? Math.max(0, feeTotal - feePaid));

    return {
      ...row,
      feeTotal,
      feePaid,
      feeDue,
      feeStatus: isDropped
        ? 'Dropped'
        : feeTotal === 0
          ? 'Not Enrolled'
          : feeDue === 0
            ? 'Paid'
            : feePaid > 0
              ? 'Partial'
              : 'Overdue',
      accountStatus: acc?.is_active ? 'Active' : 'Pending Activation',
      activationDate: acc?.activated_at || null,
      createdAt: acc?.created_at || user.created_at || null,
      enrollments: Array.isArray(timelineData.enrollments) ? timelineData.enrollments : [],
      payments: Array.isArray(timelineData.payments) ? timelineData.payments : [],
      timeline: Array.isArray(timelineData.timeline) ? timelineData.timeline : [],
    };
  });
}

router.get('/profile', async (req, res) => {
  try {
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Linked student record not found' });
    }

    const profile = await fetchStudentProfilePayload(studentDbId, req.user);
    if (!profile) {
      return res.status(404).json({ success: false, error: 'Student profile not found' });
    }

    return res.json({ success: true, data: profile });
  } catch (err) {
    console.error('Get student profile error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load student profile' });
  }
});

const updateStudentProfileSchema = z.object({
  phone: z.string().trim().optional(),
  dob: z.string().trim().nullable().optional(),
  gender: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  guardian: z.string().trim().max(120).nullable().optional(),
  guardianPhone: z.string().trim().nullable().optional(),
  qualification: z.string().trim().max(120).nullable().optional(),
  college: z.string().trim().max(200).nullable().optional(),
  passingYear: z.union([z.string().trim(), z.number()]).nullable().optional(),
});

router.put('/profile', validateBody(updateStudentProfileSchema), async (req, res) => {
  try {
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Linked student record not found' });
    }

    const body = req.validatedBody;
    const cleanPhone = body.phone !== undefined ? String(body.phone || '').replace(/\D/g, '').slice(-10) : undefined;
    if (cleanPhone !== undefined && cleanPhone.length > 0 && cleanPhone.length < 10) {
      return res.status(400).json({ success: false, error: 'Please enter a valid 10-digit mobile number.' });
    }

    const cleanGuardianPhone =
      body.guardianPhone !== undefined ? String(body.guardianPhone || '').replace(/\D/g, '').slice(-10) : undefined;
    if (cleanGuardianPhone !== undefined && cleanGuardianPhone.length > 0 && cleanGuardianPhone.length < 10) {
      return res.status(400).json({ success: false, error: 'Guardian phone must be a valid 10-digit number.' });
    }

    let effectiveDob = undefined;
    if (body.dob !== undefined) {
      const rawDob = String(body.dob || '').trim();
      if (!rawDob) {
        effectiveDob = null;
      } else {
        const d = new Date(rawDob);
        if (isNaN(d.getTime()) || d > new Date()) {
          return res.status(400).json({ success: false, error: 'Date of birth cannot be in the future.' });
        }
        effectiveDob = rawDob.split('T')[0];
      }
    }

    let cleanPassingYear = undefined;
    if (body.passingYear !== undefined) {
      const rawYear = String(body.passingYear ?? '').trim();
      if (!rawYear) {
        cleanPassingYear = null;
      } else if (!/^(19|20)\d{2}$/.test(rawYear) || Number(rawYear) < 1980 || Number(rawYear) > 2035) {
        return res.status(400).json({ success: false, error: 'Passing year must be between 1980 and 2035.' });
      } else {
        cleanPassingYear = rawYear;
      }
    }

    await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
      await client.query(
        `UPDATE students
         SET phone = COALESCE(NULLIF($1, ''), phone),
             date_of_birth = CASE WHEN $2::boolean THEN $3::date ELSE date_of_birth END,
             gender = CASE WHEN $4::boolean THEN $5 ELSE gender END,
             address = CASE WHEN $6::boolean THEN $7 ELSE address END,
             guardian_name = CASE WHEN $8::boolean THEN $9 ELSE guardian_name END,
             guardian_phone = CASE WHEN $10::boolean THEN $11 ELSE guardian_phone END,
             qualification = CASE WHEN $12::boolean THEN $13 ELSE qualification END,
             college = CASE WHEN $14::boolean THEN $15 ELSE college END,
             passing_year = CASE WHEN $16::boolean THEN $17 ELSE passing_year END
         WHERE id = $18`,
        [
          cleanPhone || '',
          effectiveDob !== undefined,
          effectiveDob ?? null,
          body.gender !== undefined,
          body.gender || null,
          body.address !== undefined,
          body.address || null,
          body.guardian !== undefined,
          body.guardian || null,
          cleanGuardianPhone !== undefined,
          cleanGuardianPhone || null,
          body.qualification !== undefined,
          body.qualification || null,
          body.college !== undefined,
          body.college || null,
          cleanPassingYear !== undefined,
          cleanPassingYear ?? null,
          studentDbId,
        ]
      );
    });

    const updated = await fetchStudentProfilePayload(studentDbId, req.user);
    return res.json({ success: true, data: updated, message: 'Profile updated successfully.' });
  } catch (err) {
    console.error('Update student profile error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update student profile' });
  }
});

function computeCompletionPercentage({ lifecycleStatus, batchStatus, startDate, endDate }) {
  const lc = String(lifecycleStatus || '').trim().toLowerCase();
  const bs = String(batchStatus || '').trim().toLowerCase();
  if (lc === 'completed' || bs === 'completed') return 100;
  if (lc === 'dropped') return 0;

  if (startDate && endDate) {
    const startMs = new Date(startDate).getTime();
    const endMs = new Date(endDate).getTime();
    const nowMs = Date.now();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      if (nowMs <= startMs) return 0;
      if (nowMs >= endMs) return 100;
      return Math.round(((nowMs - startMs) / (endMs - startMs)) * 100);
    }
  }
  if (bs === 'ongoing') return 35;
  return 0;
}

router.get('/courses', async (req, res) => {
  try {
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Linked student record not found' });
    }

    const data = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
      const enrRes = await client.query(
        `SELECT
           e.id AS enrollment_id,
           TO_CHAR(e.enrollment_date, 'YYYY-MM-DD') AS enrollment_date,
           COALESCE(e.lifecycle_status, e.status, 'Active') AS lifecycle_status,
           c.id AS course_id,
           c.name AS course_name,
           c.code AS course_code,
           c.category AS course_category,
           c.duration_weeks,
           c.description AS course_description,
           ct.name AS course_trainer_name,
           b.id AS batch_id,
           b.batch_code,
           b.batch_name,
           TO_CHAR(b.start_date, 'YYYY-MM-DD') AS start_date,
           TO_CHAR(b.end_date, 'YYYY-MM-DD') AS end_date,
           b.schedule_time,
           b.working_days,
           b.mode AS batch_mode,
           b.room AS batch_room,
           b.status AS batch_status,
           b.instructor_name AS batch_instructor_name,
           bt.name AS batch_trainer_name
         FROM enrollments e
         LEFT JOIN courses c ON e.course_id = c.id
         LEFT JOIN trainers ct ON c.trainer_id = ct.id
         LEFT JOIN batches b ON e.batch_id = b.id
         LEFT JOIN trainers bt ON b.trainer_id = bt.id
         WHERE e.student_id = $1
           AND e.deleted_at IS NULL
         ORDER BY e.enrollment_date DESC NULLS LAST, e.id DESC`,
        [studentDbId]
      );

      let rows = enrRes.rows || [];

      if (rows.length === 0) {
        const fallbackRes = await client.query(
          `SELECT
             NULL::int AS enrollment_id,
             TO_CHAR(COALESCE(s.date, s.created_at::date), 'YYYY-MM-DD') AS enrollment_date,
             COALESCE(s.enrollment_status, 'Active') AS lifecycle_status,
             c.id AS course_id,
             COALESCE(c.name, s.course) AS course_name,
             c.code AS course_code,
             c.category AS course_category,
             c.duration_weeks,
             c.description AS course_description,
             ct.name AS course_trainer_name,
             b.id AS batch_id,
             b.batch_code,
             COALESCE(b.batch_name, a.batch) AS batch_name,
             TO_CHAR(b.start_date, 'YYYY-MM-DD') AS start_date,
             TO_CHAR(b.end_date, 'YYYY-MM-DD') AS end_date,
             b.schedule_time,
             b.working_days,
             b.mode AS batch_mode,
             b.room AS batch_room,
             b.status AS batch_status,
             b.instructor_name AS batch_instructor_name,
             bt.name AS batch_trainer_name
           FROM students s
           LEFT JOIN admissions a ON a.admission_no = s.admission_no AND a.deleted_at IS NULL
           LEFT JOIN courses c ON LOWER(TRIM(c.name)) = LOWER(TRIM(COALESCE(NULLIF(s.course, ''), a.course)))
           LEFT JOIN trainers ct ON c.trainer_id = ct.id
           LEFT JOIN batches b ON LOWER(TRIM(b.batch_name)) = LOWER(TRIM(a.batch)) AND b.deleted_at IS NULL
           LEFT JOIN trainers bt ON b.trainer_id = bt.id
           WHERE s.id = $1 AND (s.course IS NOT NULL OR a.course IS NOT NULL OR a.batch IS NOT NULL)
           LIMIT 1`,
          [studentDbId]
        );
        rows = fallbackRes.rows || [];
      }

      return rows.map((r, idx) => {
        const courseTrainer = r.course_trainer_name || r.batch_trainer_name || r.batch_instructor_name || 'Unassigned';
        const batchTrainer = r.batch_trainer_name || r.batch_instructor_name || r.course_trainer_name || 'Unassigned';
        const completionPercentage = computeCompletionPercentage({
          lifecycleStatus: r.lifecycle_status,
          batchStatus: r.batch_status,
          startDate: r.start_date,
          endDate: r.end_date,
        });

        const syllabusItems = r.course_description
          ? String(r.course_description)
              .split(/\r?\n|•|;/)
              .map((line) => line.trim())
              .filter(Boolean)
          : [];

        return {
          id: r.enrollment_id || `fallback-${idx}`,
          enrollmentId: r.enrollment_id || null,
          enrollmentDate: r.enrollment_date || null,
          status: r.lifecycle_status || 'Active',
          completionPercentage,
          course: {
            id: r.course_id || null,
            code: r.course_code || (r.course_id ? `CRS-${r.course_id}` : 'N/A'),
            name: r.course_name || 'Course Not Assigned',
            category: r.course_category || 'Academic Program',
            durationWeeks: r.duration_weeks != null ? Number(r.duration_weeks) : null,
            description: r.course_description || '',
            trainerName: courseTrainer,
            syllabus: syllabusItems,
            coveredTopics: [],
            learningMaterials: [],
          },
          batch: r.batch_id || r.batch_name
            ? {
                id: r.batch_id || null,
                batchCode: r.batch_code || (r.batch_id ? `BATCH-${String(r.batch_id).padStart(3, '0')}` : 'N/A'),
                name: r.batch_name || 'Batch Not Assigned',
                startDate: r.start_date || null,
                endDate: r.end_date || null,
                timing: r.schedule_time || 'TBD',
                workingDays: r.working_days || 'Mon-Fri',
                mode: r.batch_mode || 'Classroom',
                room: r.batch_room || '',
                trainerName: batchTrainer,
                status: r.batch_status || 'Ongoing',
              }
            : null,
        };
      });
    });

    return res.json({ success: true, data });
  } catch (err) {
    console.error('Get student courses error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load enrolled courses and batches' });
  }
});

router.get('/fees', async (req, res) => {
  try {
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Linked student record not found' });
    }

    const payload = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
      const stuRes = await client.query(
        `SELECT s.id, s.student_id_code AS "studentId",
                CONCAT_WS(' ', s.first_name, s.last_name) AS name,
                s.email, s.phone, s.admission_no AS "admissionNo", s.course,
                NULL::text AS batch
         FROM students s
         WHERE s.id = $1
         LIMIT 1`,
        [studentDbId]
      );
      const student = stuRes.rows[0];
      if (!student) return null;

      const colsRes = await client.query(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name IN ('enrollments', 'fee_payments', 'admissions')`
      );
      const hasCol = (tbl, col) =>
        colsRes.rows.some((r) => r.table_name === tbl && r.column_name === col);

      const hasLifecycle = hasCol('enrollments', 'lifecycle_status');
      const hasAdmissionId = hasCol('enrollments', 'admission_id');
      const hasFeesPaid = hasCol('fee_payments', 'fees_paid');
      const hasTotalFees = hasCol('fee_payments', 'total_fees');
      const hasRemainingFees = hasCol('fee_payments', 'remaining_fees');
      const hasCourseSnapshot = hasCol('fee_payments', 'course_snapshot');
      const hasStuSnapshot = hasCol('fee_payments', 'student_id_code_snapshot');

      const admJoinCond = hasAdmissionId
        ? `(a.id = e.admission_id OR (a.admission_no IS NOT NULL AND a.admission_no = $2))`
        : `(a.admission_no IS NOT NULL AND a.admission_no = $2)`;

      const enrRes = await client.query(
        `SELECT
           e.id AS enrollment_id,
           e.total_fee,
           e.discount,
           e.paid_fee,
           e.due_fee,
           TO_CHAR(e.enrollment_date, 'YYYY-MM-DD') AS enrollment_date,
           ${hasLifecycle ? `COALESCE(e.lifecycle_status, e.status, 'Active')` : `COALESCE(e.status, 'Active')`} AS lifecycle_status,
           c.name AS course_name,
           c.code AS course_code,
           b.batch_name,
           a.payment_plan,
           a.discount_reason,
           TO_CHAR(a.admission_date, 'YYYY-MM-DD') AS admission_date,
           a.admission_fee_paid
         FROM enrollments e
         LEFT JOIN courses c ON e.course_id = c.id
         LEFT JOIN batches b ON e.batch_id = b.id
         LEFT JOIN LATERAL (
           SELECT payment_plan, discount_reason, admission_date, admission_fee_paid
           FROM admissions a
           WHERE ${admJoinCond}
           ORDER BY id DESC
           LIMIT 1
         ) a ON true
         WHERE e.student_id = $1 AND e.deleted_at IS NULL
         ORDER BY e.enrollment_date DESC NULLS LAST, e.id DESC`,
        [studentDbId, student.admissionNo || null]
      );

      let enrollments = enrRes.rows || [];
      if (enrollments.length === 0 && student.admissionNo) {
        const admFallbackRes = await client.query(
          `SELECT
             NULL::int AS enrollment_id,
             COALESCE(total_course_fee, 0) AS total_fee,
             COALESCE(discount, 0) AS discount,
             COALESCE(admission_fee_paid, 0) AS paid_fee,
             COALESCE(fee_due, 0) AS due_fee,
             TO_CHAR(admission_date, 'YYYY-MM-DD') AS enrollment_date,
             COALESCE(status, 'Active') AS lifecycle_status,
             course AS course_name,
             NULL::text AS course_code,
             batch AS batch_name,
             payment_plan,
             discount_reason,
             TO_CHAR(admission_date, 'YYYY-MM-DD') AS admission_date,
             admission_fee_paid
           FROM admissions
           WHERE admission_no = $1
           ORDER BY id DESC
           LIMIT 1`,
          [student.admissionNo]
        );
        enrollments = admFallbackRes.rows || [];
      }

      if (!student.batch && enrollments[0]?.batch_name) {
        student.batch = enrollments[0].batch_name;
      }
      const enrollmentIds = enrollments.map((e) => e.enrollment_id).filter(Boolean);

      let payments = [];
      if (enrollmentIds.length > 0 || (hasStuSnapshot && student.studentId)) {
        const paidExpr = hasFeesPaid ? 'f.fees_paid' : 'f.amount';
        const totalExpr = hasTotalFees ? 'f.total_fees' : 'NULL::numeric';
        const remExpr = hasRemainingFees ? 'f.remaining_fees' : 'NULL::numeric';
        const courseExpr = hasCourseSnapshot
          ? 'COALESCE(c.name, f.course_snapshot)'
          : 'c.name';
        const whereClause = hasStuSnapshot
          ? `(CARDINALITY($1::int[]) > 0 AND f.enrollment_id = ANY($1::int[])) OR ($2::text <> '' AND f.student_id_code_snapshot = $2)`
          : `(CARDINALITY($1::int[]) > 0 AND f.enrollment_id = ANY($1::int[]))`;
        const queryParams = hasStuSnapshot ? [enrollmentIds, student.studentId || ''] : [enrollmentIds];

        const payRes = await client.query(
          `SELECT
             f.id,
             f.enrollment_id,
             f.receipt_no,
             ${paidExpr} AS fees_paid,
             ${totalExpr} AS total_fees,
             ${remExpr} AS remaining_fees,
             f.payment_mode,
             f.payment_date,
             f.received_by,
             f.notes,
             ${courseExpr} AS course_name
           FROM fee_payments f
           LEFT JOIN enrollments e ON f.enrollment_id = e.id
           LEFT JOIN courses c ON e.course_id = c.id
           WHERE ${whereClause}
           ORDER BY f.payment_date DESC NULLS LAST, f.id DESC`,
          queryParams
        );
        payments = payRes.rows || [];
      }

      const todayYmd = getTodayISTDateStr();
      let totalFees = 0;
      let totalDiscount = 0;
      let totalPaid = 0;
      let pendingBalance = 0;
      const discounts = [];
      const installments = [];
      const courseBreakdown = [];

      for (const enr of enrollments) {
        const isDropped = String(enr.lifecycle_status || '').toLowerCase() === 'dropped';
        const tf = Number(enr.total_fee || 0);
        const disc = Number(enr.discount || 0);
        const pf = Number(enr.paid_fee || 0);
        const net = Math.max(0, tf - disc);
        const df = isDropped ? 0 : Math.max(0, Number(enr.due_fee ?? net - pf));

        totalFees += tf;
        totalDiscount += disc;
        totalPaid += pf;
        pendingBalance += df;

        courseBreakdown.push({
          id: enr.enrollment_id ? `enr-${enr.enrollment_id}` : `adm-${courseBreakdown.length}`,
          enrollmentId: enr.enrollment_id || null,
          course: enr.course_name || student.course || 'Course',
          courseCode: enr.course_code || '',
          batch: enr.batch_name || '',
          lifecycleStatus: enr.lifecycle_status || 'Active',
          paymentPlan: enr.payment_plan || 'Full Payment',
          enrollmentDate: enr.enrollment_date || null,
          totalFee: tf,
          discount: disc,
          netFee: net,
          paidAmount: pf,
          remainingBalance: df,
          feeStatus: isDropped
            ? 'Dropped'
            : tf === 0
              ? 'Not Enrolled'
              : df === 0
                ? 'Paid'
                : pf > 0
                  ? 'Partial'
                  : 'Pending',
        });

        if (disc > 0 || enr.discount_reason) {
          discounts.push({
            id: `disc-${enr.enrollment_id}`,
            course: enr.course_name || student.course || 'Course',
            amount: disc,
            reason: enr.discount_reason || 'Institute Scholarship / Fee Waiver',
            netFee: Math.max(0, tf - disc),
          });
        }

        if (!isDropped && df > 0) {
          const nextDue = computeNextInstallmentDueInfo({
            enrollmentDate: enr.enrollment_date,
            admissionDate: enr.admission_date,
            totalFee: tf,
            discount: disc,
            initialPaidFee: enr.admission_fee_paid,
            currentPaidFee: pf,
            dueFee: df,
            paymentPlan: enr.payment_plan,
          });
          if (nextDue) {
            const status =
              nextDue.dueDateYmd < todayYmd
                ? 'Overdue'
                : nextDue.dueDateYmd === todayYmd
                  ? 'Due Today'
                  : 'Upcoming';
            installments.push({
              id: `inst-${enr.enrollment_id}`,
              course: enr.course_name || student.course || 'Course',
              installmentNumber: nextDue.installmentNumber,
              dueDate: nextDue.dueDateYmd,
              amount: Number(nextDue.installmentAmount || df),
              remainingDue: df,
              paymentPlan: nextDue.paymentPlan,
              status,
            });
          }
        }
      }

      const netFees = Math.max(0, totalFees - totalDiscount);
      const feeStatus =
        enrollments.length > 0 && enrollments.every((e) => String(e.lifecycle_status).toLowerCase() === 'dropped')
          ? 'Dropped'
          : totalFees === 0
            ? 'Not Enrolled'
            : pendingBalance === 0
              ? 'Paid'
              : totalPaid > 0
                ? 'Partial'
                : 'Overdue';

      const transactions = payments.map((p) => {
        const isReversal = String(p.notes || '').toUpperCase().includes('REVERSAL') || Number(p.fees_paid) < 0;
        return {
          id: p.id,
          transactionId: p.receipt_no,
          receiptNo: p.receipt_no,
          course: p.course_name || student.course || 'Tuition Fee',
          amount: Number(p.fees_paid || 0),
          totalFees: p.total_fees != null ? Number(p.total_fees) : netFees,
          remainingFees: p.remaining_fees != null ? Number(p.remaining_fees) : null,
          paymentMethod: p.payment_mode || 'UPI / Bank',
          paymentDate: p.payment_date,
          receivedBy: p.received_by || 'Finance Desk',
          verificationStatus: isReversal ? 'Reversed' : 'Verified',
          notes: p.notes || '',
        };
      });

      return {
        student,
        summary: {
          totalFees,
          totalDiscount,
          netFees,
          totalPaid,
          pendingBalance,
          feeStatus,
        },
        courseBreakdown,
        installments,
        discounts,
        transactions,
      };
    });

    if (!payload) {
      return res.status(404).json({ success: false, error: 'Student record not found' });
    }

    return res.json({ success: true, data: payload });
  } catch (err) {
    console.error('Get student fees error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load student fees and payments' });
  }
});

function splitTimeRange(timeSlot = '') {
  const str = String(timeSlot || '').trim();
  if (!str) return { startTime: 'TBD', endTime: 'TBD' };
  const parts = str.split(/\s*[-–]\s*/);
  if (parts.length >= 2) {
    return {
      startTime: parts[0].trim(),
      endTime: parts.slice(1).join(' - ').trim(),
    };
  }
  return { startTime: str, endTime: '—' };
}

function buildStudentBatchSessions(batch, rangeStart, rangeEnd, todayYmd) {
  const results = [];
  if (!batch || !rangeStart || !rangeEnd) return results;

  const batchStatus = String(batch.status || 'Ongoing').toLowerCase();
  if (batchStatus === 'cancelled') return results;

  const batchStart = batch.startDate || rangeStart;
  const effectiveStart = batchStart > rangeStart ? batchStart : rangeStart;
  const effectiveEnd = batch.endDate && batch.endDate < rangeEnd ? batch.endDate : rangeEnd;

  const rescheduledList = Array.isArray(batch.rescheduledSessions) ? batch.rescheduledSessions : [];
  const rescheduledByDate = new Map();
  rescheduledList.forEach((entry) => {
    if (entry?.originalDate) {
      rescheduledByDate.set(String(entry.originalDate).slice(0, 10), entry);
    }
  });

  const seenDates = new Set();

  if (effectiveStart <= effectiveEnd) {
    let cursor = effectiveStart;
    let guard = 0;
    while (cursor <= effectiveEnd && guard < 120) {
      const resched = rescheduledByDate.get(cursor);
      const working = isWorkingDayYMD(cursor, batch.workingDays);
      if (working || resched) {
        seenDates.add(cursor);
        const isCancelled = Boolean(resched?.isCancelled);
        const isRescheduled = Boolean(resched) && !isCancelled;
        const timeSlot = resched?.newTime || batch.timing || '09:00 AM - 11:30 AM';
        const { startTime, endTime } = splitTimeRange(timeSlot);
        const roomOrLink = resched?.newRoom || batch.room || (String(batch.mode).toLowerCase() === 'online' ? 'Online Meeting' : 'Lab 1');
        const status = isCancelled
          ? 'Cancelled'
          : isRescheduled
            ? 'Rescheduled'
            : cursor < todayYmd
              ? 'Completed'
              : 'Scheduled';

        results.push({
          id: `stu-batch-${batch.id}-${cursor}`,
          batchId: batch.id,
          batchName: batch.name,
          batchCode: batch.batchCode,
          course: batch.course,
          trainerName: batch.trainerName,
          date: cursor,
          timeSlot,
          startTime,
          endTime,
          mode: batch.mode || 'Classroom',
          locationOrLink: roomOrLink,
          isRescheduled,
          isCancelled,
          rescheduleNote:
            resched?.rescheduleNote ||
            (isCancelled
              ? 'Class cancelled by trainer/administration'
              : isRescheduled
                ? `Rescheduled to ${timeSlot} (${roomOrLink})`
                : ''),
          originalTime: batch.timing || '09:00 AM - 11:30 AM',
          status,
        });
      }
      cursor = addDaysToYMD(cursor, 1);
      guard += 1;
    }
  }

  rescheduledByDate.forEach((resched, origDate) => {
    if (origDate >= rangeStart && origDate <= rangeEnd && !seenDates.has(origDate)) {
      const isCancelled = Boolean(resched?.isCancelled);
      const timeSlot = resched?.newTime || batch.timing || '09:00 AM - 11:30 AM';
      const { startTime, endTime } = splitTimeRange(timeSlot);
      const roomOrLink = resched?.newRoom || batch.room || 'Lab 1';
      results.push({
        id: `stu-batch-${batch.id}-${origDate}`,
        batchId: batch.id,
        batchName: batch.name,
        batchCode: batch.batchCode,
        course: batch.course,
        trainerName: batch.trainerName,
        date: origDate,
        timeSlot,
        startTime,
        endTime,
        mode: batch.mode || 'Classroom',
        locationOrLink: roomOrLink,
        isRescheduled: !isCancelled,
        isCancelled,
        rescheduleNote:
          resched?.rescheduleNote ||
          (isCancelled ? 'Class cancelled by trainer/administration' : `Rescheduled to ${timeSlot} (${roomOrLink})`),
        originalTime: batch.timing || '09:00 AM - 11:30 AM',
        status: isCancelled ? 'Cancelled' : 'Rescheduled',
      });
    }
  });

  return results;
}

router.get('/timetable', async (req, res) => {
  try {
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Linked student record not found' });
    }

    const todayYmd = getTodayISTDateStr();
    const monthParam = req.query.month && /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : '';
    let rangeStart = addDaysToYMD(todayYmd, -30);
    let rangeEnd = addDaysToYMD(todayYmd, 45);
    if (monthParam) {
      const [my, mm] = monthParam.split('-').map(Number);
      const lastDay = new Date(Date.UTC(my, mm, 0)).getUTCDate();
      const monthStart = `${monthParam}-01`;
      const monthEnd = `${monthParam}-${String(lastDay).padStart(2, '0')}`;
      if (monthStart < rangeStart) rangeStart = monthStart;
      if (monthEnd > rangeEnd) rangeEnd = monthEnd;
    }

    const payload = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
      const stuRes = await client.query(
        `SELECT s.id, s.admission_no
         FROM students s
         WHERE s.id = $1
         LIMIT 1`,
        [studentDbId]
      );
      const stu = stuRes.rows[0];
      if (!stu) return null;

      const enrBatchesRes = await client.query(
        `SELECT DISTINCT
           b.id,
           b.batch_code,
           b.batch_name,
           TO_CHAR(b.start_date, 'YYYY-MM-DD') AS start_date,
           TO_CHAR(b.end_date, 'YYYY-MM-DD') AS end_date,
           b.schedule_time,
           b.working_days,
           b.mode,
           b.room,
           b.status,
           b.instructor_name,
           b.rescheduled_sessions,
           c.name AS course_name,
           t.name AS trainer_name
         FROM enrollments e
         JOIN batches b ON e.batch_id = b.id
         LEFT JOIN courses c ON COALESCE(b.course_id, e.course_id) = c.id
         LEFT JOIN trainers t ON b.trainer_id = t.id
         WHERE e.student_id = $1
           AND e.deleted_at IS NULL
           AND b.deleted_at IS NULL
           AND COALESCE(e.lifecycle_status, 'Active') <> 'Dropped'
         ORDER BY b.id ASC`,
        [studentDbId]
      );

      let batchRows = enrBatchesRes.rows || [];
      if (batchRows.length === 0 && stu.admission_no) {
        const admBatchRes = await client.query(
          `SELECT DISTINCT
             b.id,
             b.batch_code,
             b.batch_name,
             TO_CHAR(b.start_date, 'YYYY-MM-DD') AS start_date,
             TO_CHAR(b.end_date, 'YYYY-MM-DD') AS end_date,
             b.schedule_time,
             b.working_days,
             b.mode,
             b.room,
             b.status,
             b.instructor_name,
             b.rescheduled_sessions,
             COALESCE(c.name, a.course) AS course_name,
             t.name AS trainer_name
           FROM admissions a
           JOIN batches b ON LOWER(TRIM(b.batch_name)) = LOWER(TRIM(a.batch))
           LEFT JOIN courses c ON b.course_id = c.id
           LEFT JOIN trainers t ON b.trainer_id = t.id
           WHERE a.admission_no = $1 AND b.deleted_at IS NULL
           LIMIT 3`,
          [stu.admission_no]
        );
        batchRows = admBatchRes.rows || [];
      }

      const batches = batchRows.map((r) => ({
        id: r.id,
        batchCode: r.batch_code || `BATCH-${String(r.id).padStart(3, '0')}`,
        name: r.batch_name,
        course: r.course_name || 'Assigned Course',
        trainerName: r.trainer_name || r.instructor_name || 'Faculty',
        startDate: formatDateOnly(r.start_date),
        endDate: formatDateOnly(r.end_date),
        timing: r.schedule_time || '09:00 AM - 11:30 AM',
        workingDays: r.working_days || 'Mon-Fri',
        mode: r.mode || 'Classroom',
        room: r.room || '',
        status: r.status || 'Ongoing',
        rescheduledSessions: Array.isArray(r.rescheduled_sessions) ? r.rescheduled_sessions : [],
      }));

      const sessions = batches
        .flatMap((b) => buildStudentBatchSessions(b, rangeStart, rangeEnd, todayYmd))
        .sort((a, b) => {
          if (a.date !== b.date) return a.date.localeCompare(b.date);
          return parseTimeSlotMinutes(a.timeSlot) - parseTimeSlotMinutes(b.timeSlot);
        });

      const reminders = sessions.filter(
        (s) => s.date >= todayYmd && s.date <= addDaysToYMD(todayYmd, 7) && !s.isCancelled
      );

      const changes = sessions
        .filter((s) => s.isRescheduled || s.isCancelled)
        .sort((a, b) => b.date.localeCompare(a.date));

      const history = sessions
        .filter((s) => s.date < todayYmd)
        .sort((a, b) => b.date.localeCompare(a.date));

      return {
        today: todayYmd,
        batches,
        sessions,
        reminders,
        changes,
        history,
      };
    });

    if (!payload) {
      return res.status(404).json({ success: false, error: 'Student record not found' });
    }

    return res.json({ success: true, data: payload });
  } catch (err) {
    console.error('Get student timetable error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load student timetable' });
  }
});

const certificateRequestSchema = z.object({
  enrollmentId: z.coerce.number().int().positive().optional().nullable(),
  courseId: z.coerce.number().int().positive().optional().nullable(),
  courseName: z.string().trim().min(2, 'Course name is required').max(255),
  certificateType: z
    .string()
    .trim()
    .min(2, 'Certificate type is required')
    .max(100)
    .default('Course Completion'),
  remarks: z.string().trim().max(1000).optional().nullable(),
});

// GET /api/student/certifications
router.get('/certifications', async (req, res) => {
  try {
    await ensureCertificationTables();
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Student record not linked to this account' });
    }

    const payload = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
      const studentRes = await client.query(
        `SELECT id, student_id_code AS student_id, CONCAT_WS(' ', first_name, last_name) AS name,
                email, phone, enrollment_status AS status, date AS admission_date, admission_no
         FROM students
         WHERE id = $1 AND deleted_at IS NULL
         LIMIT 1`,
        [studentDbId]
      );
      if (!studentRes.rows.length) return null;
      const student = studentRes.rows[0];

      const enrollRes = await client.query(
        `SELECT
           e.id AS enrollment_id,
           e.course_id,
           e.batch_id,
           e.enrollment_date,
           e.lifecycle_status,
           COALESCE(c.name, a.course, 'Course') AS course_name,
           c.code AS course_code,
           b.batch_name,
           b.batch_code,
           b.status AS batch_status,
           b.end_date AS batch_end_date
         FROM enrollments e
         LEFT JOIN courses c ON c.id = e.course_id
         LEFT JOIN batches b ON b.id = e.batch_id
         LEFT JOIN students s ON s.id = e.student_id
         LEFT JOIN LATERAL (
           SELECT course FROM admissions
           WHERE admission_no = s.admission_no OR (s.phone IS NOT NULL AND s.phone <> '' AND phone = s.phone)
           ORDER BY (admission_no = s.admission_no) DESC, id DESC LIMIT 1
         ) a ON TRUE
         WHERE e.student_id = $1 AND e.deleted_at IS NULL
         ORDER BY e.enrollment_date DESC NULLS LAST, e.id DESC`,
        [studentDbId]
      );

      const coursesList = enrollRes.rows.map((r) => {
        const isCompleted =
          String(r.lifecycle_status || '').toLowerCase() === 'completed' ||
          String(r.batch_status || '').toLowerCase() === 'completed';
        const batchEndDate = r.batch_end_date ? formatDateOnly(r.batch_end_date) : null;
        const requestOpensAt = batchEndDate ? addDaysToYMD(batchEndDate, -7) : null;
        const canRequestCompletion =
          isCompleted || Boolean(requestOpensAt && getTodayISTDateStr() >= requestOpensAt);
        return {
          enrollmentId: r.enrollment_id,
          courseId: r.course_id,
          courseName: r.course_name,
          courseCode: r.course_code || null,
          batchId: r.batch_id,
          batchName: r.batch_name || null,
          batchCode: r.batch_code || null,
          enrollmentStatus: r.lifecycle_status || 'Active',
          batchStatus: r.batch_status || null,
          batchEndDate: r.batch_end_date ? formatDateOnly(r.batch_end_date) : null,
          isCompleted,
          requestOpensAt,
          canRequestCompletion,
        };
      });

      const completedCourses = coursesList.filter((c) => c.isCompleted);

            const certsRes = await client.query(
        `SELECT
           sc.id,
           sc.student_id,
           sc.enrollment_id,
           sc.course_id,
           sc.course_name,
           sc.certificate_code,
           sc.certificate_type,
           sc.status,
           sc.issue_date,
           sc.remarks,
           sc.created_at,
           u.name AS issued_by_name
         FROM student_certificates sc
         LEFT JOIN crm_users u ON u.id = sc.issued_by
         WHERE sc.student_id = $1
         ORDER BY sc.issue_date DESC, sc.id DESC`,
        [studentDbId]
      );

      const reqsRes = await client.query(
        `SELECT
           r.id,
           r.student_id,
           r.enrollment_id,
           r.course_id,
           r.course_name,
           r.certificate_type,
           r.remarks,
           r.status,
           r.admin_response,
           r.reviewed_at,
           r.certificate_id,
           r.created_at,
           sc.certificate_code,
           sc.issue_date AS certificate_issue_date,
           u.name AS reviewed_by_name
         FROM student_certificate_requests r
         LEFT JOIN student_certificates sc ON sc.id = r.certificate_id
         LEFT JOIN crm_users u ON u.id = r.reviewed_by
         WHERE r.student_id = $1
         ORDER BY r.created_at DESC, r.id DESC`,
        [studentDbId]
      );

            const certByEnrollment = new Map();
certsRes.rows.forEach((c) => {
  if (c.enrollment_id) certByEnrollment.set(String(c.enrollment_id), c);
});

const pendingByEnrollment = new Map();
reqsRes.rows.forEach((r) => {
  if (r.enrollment_id && r.status === 'Pending') {
    pendingByEnrollment.set(String(r.enrollment_id), r);
  }
});

const enrolledCourses = coursesList.map((c) => {
  const cert = certByEnrollment.get(String(c.enrollmentId)) || null;
  const pending = pendingByEnrollment.get(String(c.enrollmentId)) || null;

  return {
    ...c,
    hasIssuedCertificate: Boolean(cert),
    issuedCertificate: cert
      ? {
          id: cert.id,
          enrollmentId: cert.enrollment_id,
          courseId: cert.course_id,
          courseName: cert.course_name,
          certificateCode: cert.certificate_code,
          certificateType: cert.certificate_type,
          status: cert.status,
          issueDate: cert.issue_date ? formatDateOnly(cert.issue_date) : null,
          remarks: cert.remarks || null,
          issuedByName: cert.issued_by_name || 'EduPulse Administration',
        }
      : null,
    hasPendingRequest: Boolean(pending),
    pendingRequestId: pending?.id || null,
  };
});

const eligibleCourses = enrolledCourses.filter((c) => c.canRequestCompletion);



      return {
        student: {
          id: student.id,
          studentCode: student.student_id,
          name: student.name,
          email: student.email,
        },
        certificates: certsRes.rows.map((c) => ({
          id: c.id,
          enrollmentId: c.enrollment_id,
          courseId: c.course_id,
          courseName: c.course_name,
          certificateCode: c.certificate_code,
          certificateType: c.certificate_type,
          status: c.status,
          issueDate: c.issue_date ? formatDateOnly(c.issue_date) : null,
          remarks: c.remarks || null,
          issuedByName: c.issued_by_name || 'EduPulse Administration',
          createdAt: c.created_at,
        })),
        requests: reqsRes.rows.map((r) => ({
          id: r.id,
          enrollmentId: r.enrollment_id,
          courseId: r.course_id,
          courseName: r.course_name,
          certificateType: r.certificate_type,
          remarks: r.remarks || '',
          status: r.status,
          adminResponse: r.admin_response || '',
          reviewedByName: r.reviewed_by_name || null,
          reviewedAt: r.reviewed_at || null,
          certificateId: r.certificate_id || null,
          certificateCode: r.certificate_code || null,
          certificateIssueDate: r.certificate_issue_date ? formatDateOnly(r.certificate_issue_date) : null,
          createdAt: r.created_at,
        })),
        completedCourses,
eligibleCourses,
enrolledCourses,
      };
    });

    if (!payload) {
      return res.status(404).json({ success: false, error: 'Student record not found' });
    }

    return res.json({ success: true, data: payload });
  } catch (err) {
    console.error('Get student certifications error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load student certifications' });
  }
});

// POST /api/student/certifications/requests
router.post('/certifications/requests', validateBody(certificateRequestSchema), async (req, res) => {
  try {
    await ensureCertificationTables();
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Student record not found' });
    }

    const { enrollmentId, courseId, courseName, certificateType, remarks } = req.body;

    const result = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
      const studentRes = await client.query(
        `SELECT id, student_id_code AS student_id, CONCAT_WS(' ', first_name, last_name) AS name, email
         FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [studentDbId]
      );
      if (!studentRes.rows.length) {
        return { errorStatus: 404, error: 'Student record not found' };
      }
      const student = studentRes.rows[0];

      let resolvedEnrollmentId = enrollmentId || null;
      let resolvedCourseId = courseId || null;
      let resolvedCourseName = courseName;

      if (resolvedEnrollmentId) {
        const enrRes = await client.query(
          `SELECT e.id, e.course_id, e.lifecycle_status, c.name AS course_name,
       b.status AS batch_status, b.end_date AS batch_end_date
           FROM enrollments e
           LEFT JOIN courses c ON c.id = e.course_id
           LEFT JOIN batches b ON b.id = e.batch_id
           WHERE e.id = $1 AND e.student_id = $2
           LIMIT 1`,
          [resolvedEnrollmentId, studentDbId]
        );
        if (!enrRes.rows.length) {
          return { errorStatus: 403, error: 'Enrollment does not belong to this student' };
        }
        const enr = enrRes.rows[0];
        const isCompleted =
  String(enr.lifecycle_status || '').toLowerCase() === 'completed' ||
  String(enr.batch_status || '').toLowerCase() === 'completed';

const batchEndDate = enr.batch_end_date ? formatDateOnly(enr.batch_end_date) : null;
const requestOpensAt = batchEndDate ? addDaysToYMD(batchEndDate, -7) : null;
const withinPreCompletionWindow = Boolean(
  requestOpensAt && getTodayISTDateStr() >= requestOpensAt
);

if (!isCompleted && !withinPreCompletionWindow) {
  return {
    errorStatus: 400,
    error: `Completion certificates can be requested at least 1 week before course completion${
      requestOpensAt ? ` (opens on ${requestOpensAt})` : ''
    }.`,
  };
}
        resolvedCourseId = enr.course_id || resolvedCourseId;
        resolvedCourseName = enr.course_name || resolvedCourseName;
      } else {
        // Verify student has at least one completed enrollment matching courseName
        const completedCheck = await client.query(
  `SELECT e.id, e.course_id, c.name AS course_name
   FROM enrollments e
   LEFT JOIN courses c ON c.id = e.course_id
   LEFT JOIN batches b ON b.id = e.batch_id
   WHERE e.student_id = $1
     AND LOWER(COALESCE(c.name, '')) = LOWER($2)
     AND (
       LOWER(COALESCE(e.lifecycle_status, '')) = 'completed'
       OR LOWER(COALESCE(b.status, '')) = 'completed'
       OR (b.end_date IS NOT NULL AND CURRENT_DATE >= (b.end_date - INTERVAL '7 days'))
     )
   LIMIT 1`,
  [studentDbId, courseName]
);
if (!completedCheck.rows.length) {
  return {
    errorStatus: 400,
    error: 'Certificates can only be requested for completed courses or within 1 week before completion',
  };
}
        resolvedEnrollmentId = completedCheck.rows[0].id;
        resolvedCourseId = completedCheck.rows[0].course_id || resolvedCourseId;
        resolvedCourseName = completedCheck.rows[0].course_name || resolvedCourseName;
      }

      const issuedCheck = await client.query(
  `SELECT id, certificate_code
   FROM student_certificates
   WHERE student_id = $1
     AND status = 'Issued'
     AND (
       ($2::int IS NOT NULL AND enrollment_id = $2)
       OR ($3::int IS NOT NULL AND course_id = $3 AND LOWER(course_name) = LOWER($4))
     )
   LIMIT 1`,
  [studentDbId, resolvedEnrollmentId, resolvedCourseId, resolvedCourseName]
);

if (issuedCheck.rows.length) {
  return {
    errorStatus: 409,
    error: `Certificate already issued (${issuedCheck.rows[0].certificate_code})`,
  };
}

      const dupCheck = await client.query(
        `SELECT id FROM student_certificate_requests
         WHERE student_id = $1
           AND LOWER(course_name) = LOWER($2)
           AND LOWER(certificate_type) = LOWER($3)
           AND status = 'Pending'
         LIMIT 1`,
        [studentDbId, resolvedCourseName, certificateType]
      );
      if (dupCheck.rows.length) {
        return {
          errorStatus: 409,
          error: 'A pending certificate request for this course and certificate type already exists',
        };
      }

      const insertRes = await client.query(
        `INSERT INTO student_certificate_requests
           (student_id, enrollment_id, course_id, course_name, certificate_type, remarks, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'Pending')
         RETURNING *`,
        [studentDbId, resolvedEnrollmentId, resolvedCourseId, resolvedCourseName, certificateType, remarks || null]
      );

      const directorsRes = await client.query(
        `SELECT email, name FROM crm_users WHERE role = 'director' AND is_active = true`
      );

      return {
        student,
        request: insertRes.rows[0],
        directors: directorsRes.rows,
      };
    });

    if (result.error) {
      return res.status(result.errorStatus || 400).json({ success: false, error: result.error });
    }

    const { student, request: createdReq, directors } = result;

    // In-app notification for Admin
    await createNotification({
      type: 'certificate_request',
      title: `Certificate Request: ${student.name}`,
      description: `${student.name}${student.student_id ? ` (${student.student_id})` : ''} requested a ${createdReq.certificate_type} certificate for ${createdReq.course_name}.`,
      category: 'certificate',
      related_id: createdReq.id,
      entity_type: 'certificate_request',
      event_key: `cert_req_${createdReq.id}`,
      metadata: {
        targetRole: 'admin',
        studentId: studentDbId,
        studentCode: student.student_id,
        requestId: createdReq.id,
        courseName: createdReq.course_name,
        certificateType: createdReq.certificate_type,
      },
    });

    // Email notification to Admin/Directors via Brevo
    const recipientMap = new Map();
    for (const d of directors) {
      const em = String(d.email || '').trim().toLowerCase();
      if (em) recipientMap.set(em, d.name || 'Director');
    }
    if (process.env.ADMIN_EMAIL) {
      const adminEm = String(process.env.ADMIN_EMAIL).trim().toLowerCase();
      if (adminEm && !recipientMap.has(adminEm)) {
        recipientMap.set(adminEm, 'Administrator');
      }
    }

    if (recipientMap.size > 0) {
      Promise.allSettled(
        Array.from(recipientMap.entries()).map(([toEmail, toName]) =>
          sendCertificateRequestAdminEmail({
            toEmail,
            toName,
            studentName: student.name,
            studentCode: student.student_id,
            studentEmail: student.email,
            courseName: createdReq.course_name,
            certificateType: createdReq.certificate_type,
            remarks: createdReq.remarks,
            requestId: createdReq.id,
          })
        )
      ).catch((emailErr) => console.warn('Certificate admin email error:', emailErr.message));
    }

    return res.status(201).json({
      success: true,
      data: {
        id: createdReq.id,
        enrollmentId: createdReq.enrollment_id,
        courseId: createdReq.course_id,
        courseName: createdReq.course_name,
        certificateType: createdReq.certificate_type,
        remarks: createdReq.remarks || '',
        status: createdReq.status,
        adminResponse: createdReq.admin_response || '',
        createdAt: createdReq.created_at,
      },
    });
  } catch (err) {
    console.error('Create certificate request error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to submit certificate request' });
  }
});

const attachmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.string().trim().max(120).optional().default('application/octet-stream'),
  size: z.coerce.number().int().nonnegative().max(2 * 1024 * 1024).optional().default(0),
  dataUrl: z.string().max(3 * 1024 * 1024),
});

const createStudentRequestSchema = z.object({
  category: z.enum(STUDENT_REQUEST_CATEGORIES),
  subject: z.string().trim().min(3, 'Subject must be at least 3 characters').max(255),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(4000),
  attachments: z.array(attachmentSchema).max(3, 'Maximum 3 attachments allowed').optional().default([]),
  metadata: z.record(z.any()).optional().default({}),
});

function formatStudentRequestRow(r) {
  return {
    id: r.id,
    requestCode: r.request_code,
    studentId: r.student_id,
    category: r.category,
    subject: r.subject,
    description: r.description,
    attachments: Array.isArray(r.attachments) ? r.attachments : [],
    status: r.status,
    adminResponse: r.admin_response || '',
    adminRemarks: r.admin_remarks || '',
    reviewedByName: r.reviewed_by_name || null,
    reviewedAt: r.reviewed_at || null,
    resolvedAt: r.resolved_at || null,
    statusHistory: Array.isArray(r.status_history) ? r.status_history : [],
    metadata: r.metadata && typeof r.metadata === 'object' ? r.metadata : {},
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// GET /api/student/requests
router.get('/requests', async (req, res) => {
  try {
    await ensureStudentRequestTables();
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Student record not linked to this account' });
    }

    const requests = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
      const { rows } = await client.query(
        `SELECT r.*, u.name AS reviewed_by_name
         FROM student_requests r
         LEFT JOIN crm_users u ON u.id = r.reviewed_by
         WHERE r.student_id = $1
         ORDER BY r.created_at DESC, r.id DESC`,
        [studentDbId]
      );
      return rows.map(formatStudentRequestRow);
    });

    return res.json({
      success: true,
      data: {
        requests,
        categories: STUDENT_REQUEST_CATEGORIES,
      },
    });
  } catch (err) {
    console.error('Get student requests error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load student requests' });
  }
});

// POST /api/student/requests
router.post('/requests', validateBody(createStudentRequestSchema), async (req, res) => {
  try {
    await ensureStudentRequestTables();
    const studentDbId = await resolveStudentDbId(req.user);
    if (!studentDbId) {
      return res.status(404).json({ success: false, error: 'Student record not found' });
    }

    const { category, subject, description, attachments, metadata } = req.validatedBody || req.body;

    const result = await withDbContext({ id: 0, role: 'director', trainer_id: null }, async (client) => {
      const stuRes = await client.query(
        `SELECT id, student_id_code AS student_id, CONCAT_WS(' ', first_name, last_name) AS name, email
         FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [studentDbId]
      );
      if (!stuRes.rows.length) {
        return { errorStatus: 404, error: 'Student record not found' };
      }
      const student = stuRes.rows[0];

      const seqRes = await client.query(`SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM student_requests`);
      const nextId = Number(seqRes.rows[0]?.next_id || 1);
      const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
      const requestCode = `REQ-${new Date().getFullYear()}-${String(nextId).padStart(4, '0')}-${rand}`;

      const initialHistory = [
        {
          status: 'Pending',
          note: 'Request submitted by student.',
          actorName: student.name || 'Student',
          actorRole: 'student',
          timestamp: new Date().toISOString(),
        },
      ];

      const insertRes = await client.query(
        `INSERT INTO student_requests
           (request_code, student_id, category, subject, description, attachments, status, status_history, metadata)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'Pending', $7::jsonb, $8::jsonb)
         RETURNING *`,
        [
          requestCode,
          studentDbId,
          category,
          subject,
          description,
          JSON.stringify(attachments || []),
          JSON.stringify(initialHistory),
          JSON.stringify(metadata || {}),
        ]
      );

      const directorsRes = await client.query(
        `SELECT email, name FROM crm_users WHERE role = 'director' AND is_active = true`
      );

      return {
        student,
        created: insertRes.rows[0],
        directors: directorsRes.rows,
      };
    });

    if (result.error) {
      return res.status(result.errorStatus || 400).json({ success: false, error: result.error });
    }

    const { student, created, directors } = result;

    await createNotification({
      type: 'student_request',
      title: `New ${created.category} Request: ${student.name}`,
      description: `${created.request_code} • ${created.subject}`,
      category: 'Requests',
      related_id: created.id,
      entity_type: 'student_request',
      event_key: `stu_req_new:${created.id}`,
      metadata: {
        targetRole: 'admin',
        requestId: created.id,
        requestCode: created.request_code,
        studentId: studentDbId,
        category: created.category,
      },
    }).catch((err) => console.warn('Student request admin notification warning:', err.message));

    const recipientMap = new Map();
    for (const d of directors) {
      const em = String(d.email || '').trim().toLowerCase();
      if (em) recipientMap.set(em, d.name || 'Director');
    }
    if (process.env.ADMIN_EMAIL) {
      const adminEm = String(process.env.ADMIN_EMAIL).trim().toLowerCase();
      if (adminEm && !recipientMap.has(adminEm)) recipientMap.set(adminEm, 'Administrator');
    }

    if (recipientMap.size > 0) {
      Promise.allSettled(
        Array.from(recipientMap.entries()).map(([toEmail, toName]) =>
          sendStudentRequestAdminEmail({
            toEmail,
            toName,
            studentName: student.name,
            studentCode: student.student_id,
            studentEmail: student.email,
            requestCode: created.request_code,
            category: created.category,
            subject: created.subject,
            description: created.description,
          })
        )
      ).catch((err) => console.warn('Student request admin email warning:', err.message));
    }

    return res.status(201).json({
      success: true,
      data: formatStudentRequestRow(created),
    });
  } catch (err) {
    console.error('Create student request error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to submit request' });
  }
});

export default router;

import express from 'express';
import { z } from 'zod';
import { withDbContext } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { getStudentActivityTimeline } from '../services/enrollmentService.js';
import { ensureStudentAuthTables } from '../utils/studentAuthTables.js';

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

export default router;

import express from 'express';
import { pool, withDbContext } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { ensureCertificationTables } from '../utils/certificationTables.js';
import { ensureNotificationsTable } from '../notificationHelper.js';
import { formatDateOnly } from '../utils/scheduleTables.js';
import { sendCertificateStatusStudentEmail } from '../services/emailService.js';

const router = express.Router();

router.use(requireRole('director', 'counselor'));

async function insertStudentNotification({
  targetUserId,
  type,
  title,
  description,
  category = 'certificate',
  relatedId = null,
  entityType = 'certificate_request',
  eventKey = null,
  metadata = {},
}) {
  if (!targetUserId) return null;
  await ensureNotificationsTable();
  await pool.query('ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_user_id INTEGER').catch(() => null);
  const metaJson = JSON.stringify(metadata || {});
  if (eventKey) {
    const { rows } = await pool.query(
      `INSERT INTO notifications
         (target_user_id, type, title, description, category, related_id, entity_type, event_key, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT (event_key) WHERE event_key IS NOT NULL DO NOTHING
       RETURNING *`,
      [targetUserId, type, title, description, category, relatedId, entityType, String(eventKey), metaJson]
    );
    return rows[0] || null;
  }
  const { rows } = await pool.query(
    `INSERT INTO notifications
       (target_user_id, type, title, description, category, related_id, entity_type, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING *`,
    [targetUserId, type, title, description, category, relatedId, entityType, metaJson]
  );
  return rows[0] || null;
}

// GET /api/admin-certificates/requests
router.get('/requests', async (req, res) => {
  try {
    await ensureCertificationTables();
    const result = await withDbContext(req.user, async (client) => {
      const { rows } = await client.query(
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
           CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
           s.student_id_code AS student_code,
           s.email AS student_email,
           s.phone AS student_phone,
           sc.certificate_code,
           sc.issue_date AS certificate_issue_date,
           u.name AS reviewed_by_name
         FROM student_certificate_requests r
         LEFT JOIN students s ON s.id = r.student_id
         LEFT JOIN student_certificates sc ON sc.id = r.certificate_id
         LEFT JOIN crm_users u ON u.id = r.reviewed_by
         ORDER BY CASE WHEN r.status = 'Pending' THEN 0 ELSE 1 END, r.created_at DESC, r.id DESC`
      );
      return rows.map((r) => ({
        id: r.id,
        studentId: r.student_id,
        studentName: r.student_name || `Student #${r.student_id}`,
        studentCode: r.student_code || null,
        studentEmail: r.student_email || null,
        studentPhone: r.student_phone || null,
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
      }));
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    console.error('Admin get certificate requests error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load certificate requests' });
  }
});

// POST /api/admin-certificates/requests/:id/approve
router.post('/requests/:id/approve', async (req, res) => {
  try {
    await ensureCertificationTables();
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request ID' });
    }
    const adminNote = String(req.body?.adminNote || '').trim();

    const outcome = await withDbContext(req.user, async (client) => {
      const reqRes = await client.query(
        `SELECT r.*, CONCAT_WS(' ', s.first_name, s.last_name) AS student_name, s.email AS student_email, s.student_id_code AS student_code
         FROM student_certificate_requests r
         JOIN students s ON s.id = r.student_id
         WHERE r.id = $1
         LIMIT 1`,
        [requestId]
      );
      if (!reqRes.rows.length) {
        return { errorStatus: 404, error: 'Certificate request not found' };
      }
      const reqRow = reqRes.rows[0];
      if (reqRow.status !== 'Pending') {
        return { errorStatus: 409, error: `Request is already ${reqRow.status}` };
      }

      const randomSuffix = Math.random().toString(36).slice(2, 6).toUpperCase();
      const certificateCode = `CERT-${new Date().getFullYear()}-${String(reqRow.id).padStart(4, '0')}-${randomSuffix}`;

      const certRes = await client.query(
        `INSERT INTO student_certificates
           (student_id, enrollment_id, course_id, course_name, certificate_code, certificate_type, status, issue_date, issued_by, remarks)
         VALUES ($1, $2, $3, $4, $5, $6, 'Issued', CURRENT_DATE, $7, $8)
         RETURNING *`,
        [
          reqRow.student_id,
          reqRow.enrollment_id,
          reqRow.course_id,
          reqRow.course_name,
          certificateCode,
          reqRow.certificate_type,
          req.user.id,
          adminNote || reqRow.remarks || null,
        ]
      );
      const cert = certRes.rows[0];

      const updRes = await client.query(
        `UPDATE student_certificate_requests
         SET status = 'Approved',
             admin_response = $1,
             reviewed_by = $2,
             reviewed_at = NOW(),
             certificate_id = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [adminNote || 'Approved and certificate issued.', req.user.id, cert.id, requestId]
      );

      let userRes = await client.query(
        `SELECT id FROM crm_users WHERE student_id = $1 AND role = 'student' LIMIT 1`,
        [reqRow.student_id]
      );
      if (!userRes.rows.length && reqRow.student_email) {
        userRes = await client.query(
          `SELECT id FROM crm_users WHERE LOWER(email) = LOWER($1) AND role = 'student' LIMIT 1`,
          [reqRow.student_email]
        );
      }

      return {
        reqRow,
        updatedReq: updRes.rows[0],
        cert,
        studentUserId: userRes.rows[0]?.id || null,
      };
    });

    if (outcome.error) {
      return res.status(outcome.errorStatus || 400).json({ success: false, error: outcome.error });
    }

    const { reqRow, updatedReq, cert, studentUserId } = outcome;
    const issueDateStr = cert.issue_date ? formatDateOnly(cert.issue_date) : formatDateOnly(new Date());

    if (studentUserId) {
      await insertStudentNotification({
        targetUserId: studentUserId,
        type: 'certificate_status',
        title: `Certificate Issued: ${reqRow.course_name}`,
        description: `Your ${reqRow.certificate_type} certificate (${cert.certificate_code}) has been approved and is ready to download.`,
        category: 'certificate',
        relatedId: reqRow.id,
        entityType: 'certificate_request',
        eventKey: `cert_status_${reqRow.id}_approved`,
        metadata: {
          targetRole: 'student',
          requestId: reqRow.id,
          certificateId: cert.id,
          certificateCode: cert.certificate_code,
          status: 'Approved',
        },
      }).catch((err) => console.warn('Student cert notification warning:', err.message));
    }

    if (reqRow.student_email) {
      sendCertificateStatusStudentEmail({
        toEmail: reqRow.student_email,
        studentName: reqRow.student_name,
        courseName: reqRow.course_name,
        certificateType: reqRow.certificate_type,
        status: 'Approved',
        certificateCode: cert.certificate_code,
        issueDate: issueDateStr,
        adminResponse: updatedReq.admin_response,
        requestId: reqRow.id,
      }).catch((err) => console.warn('Student cert email warning:', err.message));
    }

    return res.json({
      success: true,
      data: {
        request: updatedReq,
        certificate: {
          id: cert.id,
          certificateCode: cert.certificate_code,
          issueDate: issueDateStr,
        },
      },
    });
  } catch (err) {
    console.error('Approve certificate request error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to approve certificate request' });
  }
});

// POST /api/admin-certificates/requests/:id/reject
router.post('/requests/:id/reject', async (req, res) => {
  try {
    await ensureCertificationTables();
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request ID' });
    }
    const adminNote = String(req.body?.adminNote || '').trim();

    const outcome = await withDbContext(req.user, async (client) => {
      const reqRes = await client.query(
        `SELECT r.*, CONCAT_WS(' ', s.first_name, s.last_name) AS student_name, s.email AS student_email, s.student_id_code AS student_code
         FROM student_certificate_requests r
         JOIN students s ON s.id = r.student_id
         WHERE r.id = $1
         LIMIT 1`,
        [requestId]
      );
      if (!reqRes.rows.length) {
        return { errorStatus: 404, error: 'Certificate request not found' };
      }
      const reqRow = reqRes.rows[0];
      if (reqRow.status !== 'Pending') {
        return { errorStatus: 409, error: `Request is already ${reqRow.status}` };
      }

      const updRes = await client.query(
        `UPDATE student_certificate_requests
         SET status = 'Rejected',
             admin_response = $1,
             reviewed_by = $2,
             reviewed_at = NOW(),
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [adminNote || 'Request declined by administration.', req.user.id, requestId]
      );

      let userRes = await client.query(
        `SELECT id FROM crm_users WHERE student_id = $1 AND role = 'student' LIMIT 1`,
        [reqRow.student_id]
      );
      if (!userRes.rows.length && reqRow.student_email) {
        userRes = await client.query(
          `SELECT id FROM crm_users WHERE LOWER(email) = LOWER($1) AND role = 'student' LIMIT 1`,
          [reqRow.student_email]
        );
      }

      return {
        reqRow,
        updatedReq: updRes.rows[0],
        studentUserId: userRes.rows[0]?.id || null,
      };
    });

    if (outcome.error) {
      return res.status(outcome.errorStatus || 400).json({ success: false, error: outcome.error });
    }

    const { reqRow, updatedReq, studentUserId } = outcome;

    if (studentUserId) {
      await insertStudentNotification({
        targetUserId: studentUserId,
        type: 'certificate_status',
        title: `Certificate Request Update: ${reqRow.course_name}`,
        description: `Your ${reqRow.certificate_type} certificate request was rejected.${updatedReq.admin_response ? ` Note: ${updatedReq.admin_response}` : ''}`,
        category: 'certificate',
        relatedId: reqRow.id,
        entityType: 'certificate_request',
        eventKey: `cert_status_${reqRow.id}_rejected`,
        metadata: {
          targetRole: 'student',
          requestId: reqRow.id,
          status: 'Rejected',
        },
      }).catch((err) => console.warn('Student cert notification warning:', err.message));
    }

    if (reqRow.student_email) {
      sendCertificateStatusStudentEmail({
        toEmail: reqRow.student_email,
        studentName: reqRow.student_name,
        courseName: reqRow.course_name,
        certificateType: reqRow.certificate_type,
        status: 'Rejected',
        adminResponse: updatedReq.admin_response,
        requestId: reqRow.id,
      }).catch((err) => console.warn('Student cert email warning:', err.message));
    }

    return res.json({ success: true, data: { request: updatedReq } });
  } catch (err) {
    console.error('Reject certificate request error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to reject certificate request' });
  }
});

export default router;

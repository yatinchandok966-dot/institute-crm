import express from 'express';
import { z } from 'zod';
import { withDbContext } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  ensureStudentRequestTables,
  STUDENT_REQUEST_STATUSES,
} from '../utils/studentRequestTables.js';
import { notifyStudent } from '../notificationHelper.js';
import { sendStudentRequestStatusEmail } from '../services/emailService.js';
import { formatDateOnly } from '../utils/scheduleTables.js';

const router = express.Router();

router.use(requireRole('director', 'counselor'));

const updateStatusSchema = z.object({
  status: z.enum(STUDENT_REQUEST_STATUSES),
  adminResponse: z.string().trim().max(3000).optional().default(''),
  adminRemarks: z.string().trim().max(1000).optional().default(''),
});

// GET /api/admin-student-requests
router.get('/', async (req, res) => {
  try {
    await ensureStudentRequestTables();
    const rows = await withDbContext(req.user, async (client) => {
      const resDb = await client.query(
        `SELECT
           r.*,
           CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
           s.student_id_code AS student_code,
           s.email AS student_email,
           s.phone AS student_phone,
           u.name AS reviewed_by_name
         FROM student_requests r
         LEFT JOIN students s ON s.id = r.student_id
         LEFT JOIN crm_users u ON u.id = r.reviewed_by
         ORDER BY
           CASE
             WHEN r.status = 'Pending' THEN 0
             WHEN r.status = 'Under Review' THEN 1
             ELSE 2
           END,
           r.created_at DESC,
           r.id DESC`
      );
      return resDb.rows.map((r) => ({
        id: r.id,
        requestCode: r.request_code,
        studentId: r.student_id,
        studentName: r.student_name || `Student #${r.student_id}`,
        studentCode: r.student_code || null,
        studentEmail: r.student_email || null,
        studentPhone: r.student_phone || null,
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
      }));
    });

    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Admin get student requests error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load student requests' });
  }
});

// PATCH /api/admin-student-requests/:id/status
router.patch('/:id/status', validateBody(updateStatusSchema), async (req, res) => {
  try {
    await ensureStudentRequestTables();
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request ID' });
    }

    const { status, adminResponse, adminRemarks } = req.validatedBody || req.body;
    const isTerminal = ['Approved', 'Rejected', 'Resolved'].includes(status);

    const outcome = await withDbContext(req.user, async (client) => {
      const existingRes = await client.query(
        `SELECT r.*, CONCAT_WS(' ', s.first_name, s.last_name) AS student_name, s.email AS student_email, s.student_id_code AS student_code
         FROM student_requests r
         JOIN students s ON s.id = r.student_id
         WHERE r.id = $1
         LIMIT 1`,
        [requestId]
      );
      if (!existingRes.rows.length) {
        return { errorStatus: 404, error: 'Student request not found' };
      }
      const existing = existingRes.rows[0];
      const prevHistory = Array.isArray(existing.status_history) ? existing.status_history : [];
      const nextHistory = [
        ...prevHistory,
        {
          status,
          note: adminResponse || adminRemarks || `Status updated to ${status}`,
          actorName: req.user?.name || 'Administration',
          actorRole: req.user?.role || 'director',
          timestamp: new Date().toISOString(),
        },
      ];

      const updRes = await client.query(
        `UPDATE student_requests
         SET status = $1,
             admin_response = COALESCE(NULLIF($2, ''), admin_response),
             admin_remarks = COALESCE(NULLIF($3, ''), admin_remarks),
             reviewed_by = $4,
             reviewed_at = NOW(),
             resolved_at = CASE WHEN $5::boolean THEN COALESCE(resolved_at, NOW()) ELSE NULL END,
             status_history = $6::jsonb,
             updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [
          status,
          adminResponse,
          adminRemarks,
          req.user.id,
          isTerminal,
          JSON.stringify(nextHistory),
          requestId,
        ]
      );

      return {
        existing,
        updated: updRes.rows[0],
      };
    });

    if (outcome.error) {
      return res.status(outcome.errorStatus || 400).json({ success: false, error: outcome.error });
    }

    const { existing, updated } = outcome;
    const resolutionDateStr = updated.resolved_at ? formatDateOnly(updated.resolved_at) : null;

    await notifyStudent({
      studentId: existing.student_id,
      type: 'request_status',
      title: `Request ${status}: ${existing.request_code}`,
      description: `Your ${existing.category} request ("${existing.subject}") is now ${status}.${updated.admin_response ? ` Response: ${updated.admin_response}` : ''}`,
      category: 'Requests',
      related_id: existing.id,
      entity_type: 'student_request',
      event_key: `stu_req_status:${existing.id}:${status}:${Date.now()}`,
      metadata: {
        requestId: existing.id,
        requestCode: existing.request_code,
        status,
      },
    }).catch((err) => console.warn('Student request status notification warning:', err.message));

    if (existing.student_email) {
      sendStudentRequestStatusEmail({
        toEmail: existing.student_email,
        studentName: existing.student_name,
        requestCode: existing.request_code,
        category: existing.category,
        subject: existing.subject,
        status,
        adminResponse: updated.admin_response || '',
        adminRemarks: updated.admin_remarks || '',
        resolutionDate: resolutionDateStr,
      }).catch((err) => console.warn('Student request status email warning:', err.message));
    }

    return res.json({
      success: true,
      data: {
        id: updated.id,
        requestCode: updated.request_code,
        status: updated.status,
        adminResponse: updated.admin_response || '',
        adminRemarks: updated.admin_remarks || '',
        reviewedAt: updated.reviewed_at,
        resolvedAt: updated.resolved_at,
        statusHistory: Array.isArray(updated.status_history) ? updated.status_history : [],
      },
    });
  } catch (err) {
    console.error('Admin update student request status error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update request status' });
  }
});

export default router;
